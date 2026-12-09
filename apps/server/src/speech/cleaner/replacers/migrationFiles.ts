import * as Effect from "effect/Effect";
import * as HashClassifier from "../ai/HashClassifier.ts";
import { CleanerTimeouts } from "../engine/CleanerTimeouts.ts";
import { defineReplacer } from "../engine/Replacer.ts";
import { spokenEnding } from "./hashes.ts";
import { visibleCandidates } from "./visibleCandidates.ts";

// Start with standalone Unix-seconds + revision filenames, not arbitrary paths.
const filenamePattern =
  /(?<![\p{L}\p{N}_/@#.-])\d{10}_[a-f\d]{7,64}\.py(?![\p{L}\p{N}_/-]|\.[\p{L}\p{N}])/giu;

export const migrationFiles = defineReplacer({
  id: "migration-files",
  description: "Speak confirmed migration filenames using only the revision suffix",
  matches: (text) => /\d{10}_[a-f\d]{7,64}\.py/i.test(text),
  replace: Effect.fn("migrationFiles.replace")(function* (text: string) {
    const candidates = visibleCandidates(text, filenamePattern);
    if (!candidates.length) return text;
    // A sentence that says "migration" already establishes it, so Jev is not asked.
    const unnamed = candidates.filter(({ context }) => !/\bmigrations?\b/iu.test(context));
    const timeouts = yield* CleanerTimeouts;
    const classifier = yield* HashClassifier.HashClassifier;
    const decisions = unnamed.length
      ? yield* classifier
          .classify(
            unnamed.map(({ value, context }) => ({
              value,
              context,
              kind: "migration-file" as const,
            })),
          )
          .pipe(
            Effect.timeout(timeouts.classifierMs),
            Effect.orElseSucceed(() => unnamed.map(() => false)),
          )
      : [];
    let output = "";
    let cursor = 0;
    for (const candidate of candidates) {
      const asked = unnamed.indexOf(candidate);
      if (asked !== -1 && decisions[asked] !== true) continue;
      const revision = candidate.value.slice(0, -".py".length);
      const before = text.slice(cursor, candidate.start);
      // "Run the migration `…`" already says "migration".
      const named = /\bmigration[\s`*_]*$/iu.test(before);
      output += `${before}${named ? "" : "migration "}ending ${spokenEnding(revision)}`;
      cursor = candidate.end;
    }
    return output + text.slice(cursor);
  }),
});
