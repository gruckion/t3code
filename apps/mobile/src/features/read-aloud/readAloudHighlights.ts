import { readAloudWordAt } from "@t3tools/shared/readAloudCues";

import type { ReadAloudSession } from "./readAloudPlayer";
import { readAloudPlayer } from "./readAloudSession";

/** The reply being read and the index of the word being spoken in its block, or -1. */
export interface ReadAloudPoint {
  readonly session: ReadAloudSession;
  readonly word: number;
}

type PointListener = (point: ReadAloudPoint | null) => void;

const listeners = new Map<string, Set<PointListener>>();
let point: ReadAloudPoint | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let attached = false;

function notify(key: string, value: ReadAloudPoint | null) {
  for (const listener of listeners.get(key) ?? []) listener(value);
}

function publish(next: ReadAloudPoint | null) {
  const previous = point;
  point = next;
  if (previous !== null && previous.session.key !== next?.session.key) {
    notify(previous.session.key, null);
  }
  if (next === null) return;
  if (previous?.session === next.session && previous.word === next.word) return;
  notify(next.session.key, next);
}

function tick() {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  const session = readAloudPlayer.getSession();
  if (session === null) return publish(null);
  const speech = session.speech[session.blockIndex];
  const loaded = session.loaded;
  const chunk =
    speech && loaded !== null && loaded.block === session.blockIndex
      ? speech.chunks[loaded.chunk]
      : undefined;
  if (!speech || chunk === undefined) return publish({ session, word: -1 });
  const seconds = chunk.startSeconds + readAloudPlayer.currentTime();
  const word = readAloudWordAt(speech.words, seconds);
  publish({ session, word });
  const next = speech.words[word + 1];
  if (session.status !== "playing" || next === undefined) return;
  // A timer to the next word's start, from the audio clock: no per-frame loop. As on the web.
  const delay =
    ((next.startSeconds - seconds) / Math.max(readAloudPlayer.getPlaybackRate(), 0.1)) * 1000;
  timer = setTimeout(tick, Math.max(0, delay));
}

/** Calls `listener` while the reply with `key` is read, and with null when it stops. */
export function subscribeReadAloudPoint(key: string, listener: PointListener): () => void {
  if (!attached) {
    attached = true;
    readAloudPlayer.subscribe(tick);
  }
  const set = listeners.get(key) ?? new Set();
  set.add(listener);
  listeners.set(key, set);
  // A row that mounts while its reply is read shows the highlight at once.
  if (point?.session.key === key) listener(point);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(key);
  };
}
