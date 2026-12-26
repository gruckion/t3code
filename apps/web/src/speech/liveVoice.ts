import {
  createLiveVoiceSession,
  createLiveVoiceSynthesizer,
  liveVoiceSpeechSettings,
  openLiveVoiceStream,
  prepareLiveVoiceModel,
  type LiveVoiceAudioSource,
  type LiveVoiceClip,
  type LiveVoicePlayer,
  type LiveVoiceSession,
  type LiveVoiceSnapshot,
  type LiveVoiceThread,
} from "@t3tools/client-runtime/live-voice";
import type { PreparedConnection } from "@t3tools/client-runtime/connection";
import { getEnvironmentSpeechStreamUrl } from "@t3tools/client-runtime/voice-input";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ReadAloudSettings } from "@t3tools/contracts/readAloud";
import type { SpeechTranscriptionOptions } from "@t3tools/contracts/speech";
import { useSyncExternalStore } from "react";

import { chooseRecordingMicrophone } from "./browserMicrophones";
import workletUrl from "./pcmWorklet.ts?worker&url";
import { environmentReadAloud, readAloudController } from "./readAloud";
import { requestMicrophone } from "./requestMicrophone";
import { runEnvironmentSpeech } from "./runEnvironmentSpeech";

// 200 ms chunks: voice activity, and so barge-in, is reported once per acknowledged chunk.
const LIVE_CHUNK_SAMPLES = 3_200;

function createBrowserAudioSource(onLevel: (level: number) => void): LiveVoiceAudioSource {
  let owner: AbortController | null = null;
  let media: MediaStream | null = null;
  let context: AudioContext | null = null;
  let node: AudioWorkletNode | null = null;
  const release = () => {
    node?.disconnect();
    node?.port.close();
    node = null;
    media?.getTracks().forEach((track) => track.stop());
    media = null;
    void context?.close();
    context = null;
    onLevel(0);
  };
  return {
    start: async (onPcm16k) => {
      const current = new AbortController();
      owner = current;
      const microphoneId = await chooseRecordingMicrophone();
      current.signal.throwIfAborted();
      media = await requestMicrophone(microphoneId, current.signal, true);
      const audioContext = new AudioContext();
      context = audioContext;
      await audioContext.audioWorklet.addModule(workletUrl);
      current.signal.throwIfAborted();
      const worklet = new AudioWorkletNode(audioContext, "t3-pcm-capture", {
        channelCount: 1,
        processorOptions: { chunkSamples: LIVE_CHUNK_SAMPLES, unlimited: true },
      });
      node = worklet;
      worklet.port.onmessage = ({ data }: MessageEvent<unknown>) => {
        if (owner !== current) return;
        if (typeof data === "number") onLevel(data);
        else if (data instanceof Float32Array) onPcm16k(data);
      };
      audioContext.createMediaStreamSource(media).connect(worklet);
      // The processor emits silence, keeping the graph running without playing the microphone.
      worklet.connect(audioContext.destination);
      await audioContext.resume();
      current.signal.throwIfAborted();
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- AudioWorklet MessagePorts do not accept a target origin
      worklet.port.postMessage("start");
    },
    stop: () => {
      owner?.abort();
      owner = null;
      release();
    },
  };
}

/** Plays clips back to back in this page, where the browser's echo canceller can hear them. */
function createBrowserPlayer(): LiveVoicePlayer {
  const audio = new Audio();
  audio.crossOrigin = "anonymous";
  const queue: LiveVoiceClip[] = [];
  let current: LiveVoiceClip | null = null;
  const listeners = new Set<
    (event: { readonly text: string; readonly phase: "start" | "end" }) => void
  >();
  const emit = (text: string, phase: "start" | "end") => {
    for (const listener of listeners) listener({ text, phase });
  };
  const playNext = () => {
    const clip = queue.shift() ?? null;
    current = clip;
    if (!clip) {
      audio.removeAttribute("src");
      return;
    }
    audio.src = clip.url;
    audio.defaultPlaybackRate = audio.playbackRate = clip.rate;
    emit(clip.text, "start");
    void audio.play().catch(() => finish(clip));
  };
  const finish = (clip: LiveVoiceClip) => {
    if (current !== clip) return;
    emit(clip.text, "end");
    playNext();
  };
  audio.onended = () => {
    if (current) finish(current);
  };
  audio.onerror = () => {
    if (current) finish(current);
  };
  return {
    enqueue: (clip) => {
      queue.push(clip);
      if (!current) playNext();
    },
    stop: () => {
      queue.length = 0;
      current = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    },
    onSpokenText: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

type ActiveLiveVoice = { readonly threadKey: string; readonly session: LiveVoiceSession };

let active: ActiveLiveVoice | null = null;
let level = 0;
const listeners = new Set<() => void>();
const levelListeners = new Set<() => void>();
const latestThreads = new Map<string, LiveVoiceThread>();
// Client-only: what each reply the user talked over left unread, kept after the session ends.
let interrupted: ReadonlyMap<string, number> = new Map();
const EMPTY_THREAD: LiveVoiceThread = { running: false, replies: [] };
const OFF: LiveVoiceSnapshot = {
  state: "off",
  transcript: { committed: "", tentative: "" },
  muted: false,
  error: null,
  interrupted: new Map(),
};

const notify = () => {
  for (const listener of listeners) listener();
};

/** Keeps a live session told about its thread's replies and run state. */
export function syncLiveVoiceThread(threadKey: string, thread: LiveVoiceThread) {
  latestThreads.set(threadKey, thread);
  if (active?.threadKey === threadKey) active.session.updateThread(thread);
}

export function forgetLiveVoiceThread(threadKey: string) {
  latestThreads.delete(threadKey);
}

export type LiveVoiceStartInput = {
  readonly threadKey: string;
  /** The transcription environment chosen in Voice settings. */
  readonly prepared: PreparedConnection;
  readonly environmentId: EnvironmentId;
  readonly canSend: () => boolean;
  readonly transcriptionOptions: () => SpeechTranscriptionOptions;
  readonly readAloudSettings: () => ReadAloudSettings;
  readonly send: (text: string) => Promise<void>;
  readonly onError: (message: string) => void;
};

export function startLiveVoice(input: LiveVoiceStartInput) {
  stopLiveVoice();
  // One voice at a time: a reply being read aloud would talk over the conversation.
  readAloudController.stop();
  const session = createLiveVoiceSession({
    audioSource: createBrowserAudioSource((next) => {
      level = next;
      for (const listener of levelListeners) listener();
    }),
    player: createBrowserPlayer(),
    prepareModel: () => runEnvironmentSpeech(prepareLiveVoiceModel(input.prepared)),
    openStream: openLiveVoiceStream({
      url: () => runEnvironmentSpeech(getEnvironmentSpeechStreamUrl(input.prepared)),
      options: input.transcriptionOptions,
      canSend: input.canSend,
    }),
    synthesize: createLiveVoiceSynthesizer({
      readAloud: {
        start: (text, settings, signal, blocks, from) =>
          environmentReadAloud.start(text, settings, signal, blocks, from),
      },
      settings: () => liveVoiceSpeechSettings(input.readAloudSettings(), input.environmentId),
    }),
    send: input.send,
  });
  const entry = { threadKey: input.threadKey, session };
  active = entry;
  let reportedError: string | null = null;
  session.subscribe(() => {
    const snapshot = session.getSnapshot();
    if (snapshot.interrupted.size) {
      const merged = new Map(interrupted);
      for (const [id, offset] of snapshot.interrupted)
        merged.set(`${input.threadKey}:${id}`, offset);
      interrupted = merged;
    }
    if (snapshot.error && snapshot.error !== reportedError) {
      reportedError = snapshot.error;
      input.onError(snapshot.error);
    }
    if (snapshot.state === "off" && active === entry) active = null;
    notify();
  });
  void session.start(latestThreads.get(input.threadKey) ?? EMPTY_THREAD);
  notify();
}

export function stopLiveVoice() {
  const current = active;
  if (!current) return;
  active = null;
  current.session.stop();
  notify();
}

export function liveVoiceThreadKey() {
  return active?.threadKey ?? null;
}

export function setLiveVoiceMuted(muted: boolean) {
  active?.session.setMuted(muted);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The live session of `threadKey`, or the off snapshot while it has none. */
export function useLiveVoiceSnapshot(threadKey: string | null): LiveVoiceSnapshot {
  return useSyncExternalStore(subscribe, () =>
    active && active.threadKey === threadKey ? active.session.getSnapshot() : OFF,
  );
}

export function useLiveVoiceLevel(): number {
  return useSyncExternalStore(
    (listener) => {
      levelListeners.add(listener);
      return () => {
        levelListeners.delete(listener);
      };
    },
    () => level,
  );
}

/** Where the unread rest of reply `messageId` starts, when the user talked over it. */
export function useLiveVoiceInterruption(threadKey: string, messageId: string) {
  return useSyncExternalStore(subscribe, () => interrupted.get(`${threadKey}:${messageId}`));
}

// Composers that can start a live session, by thread, for the header toggle and command palette.
const starters = new Map<string, () => void>();

export function registerLiveVoiceStarter(threadKey: string, start: () => void) {
  starters.set(threadKey, start);
  notify();
  return () => {
    if (starters.get(threadKey) !== start) return;
    starters.delete(threadKey);
    notify();
  };
}

export function canToggleLiveVoice(threadKey: string) {
  return active?.threadKey === threadKey || starters.has(threadKey);
}

export function useCanToggleLiveVoice(threadKey: string) {
  return useSyncExternalStore(subscribe, () => canToggleLiveVoice(threadKey));
}

/** Stops the thread's live session, or starts one from its composer. */
export function toggleLiveVoice(threadKey: string) {
  if (active?.threadKey === threadKey) stopLiveVoice();
  else starters.get(threadKey)?.();
}
