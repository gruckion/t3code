import type * as Path from "effect/Path";

const CACHE_KEY = /^[0-9a-f]{64}$/;

export const readAloudCacheDirectory = (path: Path.Path, stateDir: string) =>
  path.join(stateDir, "caches", "read-aloud");

/** Null for anything but a sha256 hex key, so a key can never name a path outside the cache. */
export const readAloudAudioPath = (path: Path.Path, stateDir: string, cacheKey: string) =>
  CACHE_KEY.test(cacheKey)
    ? path.join(readAloudCacheDirectory(path, stateDir), `${cacheKey}.mp3`)
    : null;
