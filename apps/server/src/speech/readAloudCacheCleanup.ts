import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import { ASSET_TOKEN_TTL_MS } from "../assets/AssetAccess.ts";

/** About 18 hours of 128 kbps speech. */
export const READ_ALOUD_CACHE_MAX_BYTES = 1024 ** 3;
/**
 * Every audio URL is issued just after its entry is written or touched, so an entry touched
 * within a URL's lifetime may be playing. The margin covers a download that starts near expiry.
 */
export const READ_ALOUD_CACHE_IN_USE_MS = ASSET_TOKEN_TTL_MS + 10 * 60 * 1000;

const ENTRY_FILE = /^([0-9a-f]{64})\.(?:mp3|json)$/;

interface Entry {
  readonly files: Array<string>;
  bytes: number;
  usedAt: number;
}

/**
 * Remove entries past `maxAgeMs`, then the least recently used until the cache fits in
 * `maxBytes`. An entry in use is never removed, even when the cache stays over the cap.
 */
export const makeReadAloudCachePruner = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const modifiedAt = (stat: FileSystem.File.Info) =>
    Option.match(stat.mtime, { onNone: () => 0, onSome: (date) => date.getTime() });

  return Effect.fn("readAloudCache.prune")(function* (input: {
    readonly directory: string;
    readonly now: number;
    readonly maxAgeMs: number | null;
    readonly maxBytes: number;
  }) {
    const removed = { files: 0, bytes: 0 };
    if (!(yield* fs.exists(input.directory))) return removed;
    const entries = new Map<string, Entry>();
    const leftovers: Array<string> = [];
    for (const name of yield* fs.readDirectory(input.directory)) {
      const file = path.join(input.directory, name);
      const key = ENTRY_FILE.exec(name)?.[1];
      // A `.tmp` file is an interrupted atomic write; `.reply` markers are handled below.
      if (key === undefined) {
        if (name.endsWith(".tmp")) leftovers.push(file);
        continue;
      }
      // A file can go between the listing and the stat, when a write replaces it.
      const stat = yield* fs.stat(file).pipe(Effect.option);
      if (Option.isNone(stat) || stat.value.type !== "File") continue;
      const entry = entries.get(key) ?? { files: [], bytes: 0, usedAt: 0 };
      entry.files.push(file);
      entry.bytes += Number(stat.value.size);
      entry.usedAt = Math.max(entry.usedAt, modifiedAt(stat.value));
      entries.set(key, entry);
    }
    const inUse = (entry: Entry) => input.now - entry.usedAt < READ_ALOUD_CACHE_IN_USE_MS;
    const remove = Effect.fnUntraced(function* (entry: Entry) {
      // A hit may have touched it since the scan.
      for (const file of entry.files) {
        const stat = yield* fs.stat(file).pipe(Effect.option);
        if (Option.isSome(stat) && input.now - modifiedAt(stat.value) < READ_ALOUD_CACHE_IN_USE_MS)
          return false;
      }
      // The metadata first: a hit needs both files, so a half-removed entry reads as a miss.
      const metadataFirst = [...entry.files].sort(
        (a, b) => Number(b.endsWith(".json")) - Number(a.endsWith(".json")),
      );
      for (const file of metadataFirst) yield* fs.remove(file, { force: true });
      removed.files++;
      removed.bytes += entry.bytes;
      return true;
    });

    let total = 0;
    const kept: Array<Entry> = [];
    for (const entry of [...entries.values()].sort((a, b) => a.usedAt - b.usedAt)) {
      const expired =
        input.maxAgeMs !== null && input.now - entry.usedAt > input.maxAgeMs && !inUse(entry);
      if (expired && (yield* remove(entry))) continue;
      kept.push(entry);
      total += entry.bytes;
    }
    for (const entry of kept) {
      if (total <= input.maxBytes) break;
      if (!inUse(entry) && (yield* remove(entry))) total -= entry.bytes;
    }
    for (const file of leftovers) {
      const stat = yield* fs.stat(file).pipe(Effect.option);
      if (Option.isSome(stat) && input.now - modifiedAt(stat.value) >= READ_ALOUD_CACHE_IN_USE_MS)
        yield* fs.remove(file, { force: true });
    }
    // A marker says every chunk of a reply is cached, so the player skips the cost prompt.
    // Entries do not record their reply, so any removal clears every marker.
    if (removed.files > 0) {
      for (const name of yield* fs.readDirectory(input.directory)) {
        if (name.endsWith(".reply"))
          yield* fs.remove(path.join(input.directory, name), { force: true });
      }
    }
    return removed;
  });
});
