import type * as Path from "effect/Path";

const CACHE_KEY = /^[0-9a-f]{64}$/;

export const readAloudCacheDirectory = (path: Path.Path, stateDir: string) =>
  path.join(stateDir, "caches", "read-aloud");

/** Null for anything but a sha256 hex key, so a key can never name a path outside the cache. */
export const readAloudAudioPath = (path: Path.Path, stateDir: string, cacheKey: string) =>
  CACHE_KEY.test(cacheKey)
    ? path.join(readAloudCacheDirectory(path, stateDir), `${cacheKey}.mp3`)
    : null;

/** Everything that changes a clip's audio. A field left out here would replay stale audio. */
export const readAloudCacheKeyParts = (input: {
  readonly voiceId: string;
  readonly modelId: string;
  readonly outputFormat: string;
  readonly text: string;
  readonly previousText: string;
  readonly nextText: string;
}) => [
  input.voiceId,
  input.modelId,
  input.outputFormat,
  input.text,
  input.previousText,
  input.nextText,
];
