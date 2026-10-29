import { clearPreloadedSource, createAudioPlayer, preload, type AudioPlayer } from "expo-audio";

import {
  acquireAudioSession,
  activateAudioSession,
  disposeAudioPlayer,
  isAudioSessionOwner,
  pauseAudioPlayer,
  releaseAudioSession,
} from "../../lib/audioSession";
import type { ReadAloudAudio, ReadAloudAudioEvents } from "./readAloudPlayer";

/** One expo-audio player for the reply being read; released when reading stops. */
export function createReadAloudAudio(): ReadAloudAudio {
  let player: AudioPlayer | null = null;
  let subscription: { readonly remove: () => void } | null = null;
  let events: ReadAloudAudioEvents | null = null;
  let token: ReturnType<typeof acquireAudioSession> | null = null;
  let loadedUrl: string | null = null;
  // Android keeps preloaded sources until they are cleared, even after a player used them.
  const preloaded = new Set<string>();

  const clearPreloaded = (url: string) => {
    if (preloaded.delete(url)) void clearPreloadedSource({ uri: url }).catch(() => {});
  };

  const releaseToken = () => {
    const previous = token;
    token = null;
    if (previous !== null) void releaseAudioSession(previous).catch(() => {});
  };

  const ensurePlayer = () => {
    if (player !== null) return player;
    const next = createAudioPlayer(null, { updateInterval: 500 });
    subscription = next.addListener("playbackStatusUpdate", (status) => {
      if (player !== next) return;
      if (status.didJustFinish) events?.onEnded();
      else if (status.error !== null) events?.onError();
    });
    player = next;
    return next;
  };

  return {
    load(url, playbackRate, nextEvents) {
      const target = ensurePlayer();
      events = nextEvents;
      target.replace({ uri: url });
      // After the replace, so the new item gets the pitch-corrected rate too.
      target.setPlaybackRate(playbackRate);
      if (loadedUrl !== null && loadedUrl !== url) clearPreloaded(loadedUrl);
      loadedUrl = url;
    },
    async play() {
      const target = player;
      if (target === null) return false;
      if (token === null || !isAudioSessionOwner(token)) {
        const next = acquireAudioSession(
          "playback",
          () => {
            token = null;
            pauseAudioPlayer(target);
            events?.onInterrupted();
          },
          () => {
            // The native player may already be released when the session is.
            try {
              pauseAudioPlayer(target);
            } catch {}
          },
        );
        if (!isAudioSessionOwner(next)) return false;
        token = next;
      }
      const owned = token;
      if (!(await activateAudioSession(owned))) return false;
      if (player !== target || token !== owned) return false;
      target.play();
      return true;
    },
    pause() {
      if (player !== null) pauseAudioPlayer(player);
      releaseToken();
    },
    setPlaybackRate(rate) {
      player?.setPlaybackRate(rate);
    },
    preload(url) {
      if (preloaded.has(url)) return;
      preloaded.add(url);
      void preload({ uri: url }).catch(() => {
        preloaded.delete(url);
      });
    },
    release() {
      events = null;
      const target = player;
      player = null;
      subscription?.remove();
      subscription = null;
      if (target !== null) disposeAudioPlayer(target);
      releaseToken();
      for (const url of preloaded) clearPreloaded(url);
      loadedUrl = null;
    },
  };
}
