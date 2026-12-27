import type { PreparedConnection } from "@t3tools/client-runtime/connection";
import {
  createLiveVoiceSession,
  createLiveVoiceSynthesizer,
  liveVoiceSpeechSettings,
  openLiveVoiceStream,
  prepareLiveVoiceModel,
  type LiveVoiceSession,
  type LiveVoiceSnapshot,
  type LiveVoiceThread,
} from "@t3tools/client-runtime/live-voice";
import { getEnvironmentSpeechStreamUrl } from "@t3tools/client-runtime/voice-input";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ReadAloudSettings } from "@t3tools/contracts/readAloud";
import { DEFAULT_SPEECH_TRANSCRIPTION_OPTIONS } from "@t3tools/contracts/speech";
import { msg } from "gt-react-native";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { makeMutable } from "react-native-reanimated";

import type { MessageResolver } from "../../i18n/messages";
import { environmentReadAloud, readAloudController } from "../read-aloud/playback";
import { runSpeech } from "../voice-input/voiceDestination";
import {
  normalizeVoiceInputDecibels,
  VOICE_WAVEFORM_SAMPLE_COUNT,
} from "../voice-input/voiceInputMetering";
import { createVoiceRecordingPermission } from "../voice-input/voiceRecordingPermission";
import { createLiveAudioSource } from "./liveAudioSource";
import { createLivePlayer } from "./livePlayer";

type ActiveLiveVoice = {
  readonly threadKey: string;
  readonly session: LiveVoiceSession;
  readonly release: () => void;
};

let active: ActiveLiveVoice | null = null;
const listeners = new Set<() => void>();
// Client-only: where each reply the user talked over stopped being read, kept after the session.
let interrupted: ReadonlyMap<string, number> = new Map();
const OFF: LiveVoiceSnapshot = {
  state: "off",
  transcript: { committed: "", tentative: "" },
  muted: false,
  error: null,
  interrupted: new Map(),
};
const SILENT_LEVELS: ReadonlyArray<number> = Array.from(
  { length: VOICE_WAVEFORM_SAMPLE_COUNT },
  () => 0,
);

/** Microphone level history for the Live bar's waveform. */
export const liveVoiceLevels = makeMutable(SILENT_LEVELS);

const notify = () => {
  for (const listener of listeners) listener();
};

export type LiveVoiceStartInput = {
  readonly threadKey: string;
  /** The transcription environment chosen in Settings → Voice. */
  readonly prepared: PreparedConnection;
  readonly environmentId: EnvironmentId;
  readonly canSend: () => boolean;
  readonly readAloudSettings: () => ReadAloudSettings;
  readonly thread: LiveVoiceThread;
  readonly send: (text: string) => Promise<void>;
  readonly onError: (message: string) => void;
  readonly resolve: MessageResolver;
};

export async function startLiveVoice(input: LiveVoiceStartInput) {
  stopLiveVoice();
  // Android's permission screen backgrounds the app, so ask before watching for background.
  const permission = createVoiceRecordingPermission(() => {});
  try {
    if (!(await permission.requestPermission()).granted) {
      input.onError(input.resolve(msg("Allow microphone access to use Live voice.")));
      return;
    }
  } finally {
    permission.dispose();
  }
  // One voice at a time: a reply being read aloud would talk over the conversation.
  readAloudController.stop();
  liveVoiceLevels.value = SILENT_LEVELS;
  const session = createLiveVoiceSession({
    audioSource: createLiveAudioSource({
      resolve: input.resolve,
      backgroundAudio: () => input.readAloudSettings().backgroundPlayback,
      onLevel: (rms) => {
        const level = normalizeVoiceInputDecibels(rms > 0 ? 20 * Math.log10(rms) : undefined);
        liveVoiceLevels.value = [...liveVoiceLevels.value.slice(1), level];
      },
      onInterrupted: (error) => {
        input.onError(error.message);
        stopLiveVoice();
      },
    }),
    player: createLivePlayer(),
    prepareModel: () => runSpeech(prepareLiveVoiceModel(input.prepared), undefined, input.canSend),
    openStream: openLiveVoiceStream({
      url: () => runSpeech(getEnvironmentSpeechStreamUrl(input.prepared), undefined, input.canSend),
      options: () => DEFAULT_SPEECH_TRANSCRIPTION_OPTIONS,
      canSend: input.canSend,
    }),
    synthesize: createLiveVoiceSynthesizer({
      readAloud: environmentReadAloud,
      settings: () => liveVoiceSpeechSettings(input.readAloudSettings(), input.environmentId),
    }),
    send: input.send,
  });
  const appState = AppState.addEventListener("change", (state) => {
    if (state === "background" && !input.readAloudSettings().backgroundPlayback) stopLiveVoice();
  });
  let reportedError: string | null = null;
  const unsubscribe = session.subscribe(() => {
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
    if (snapshot.state === "off" && active === entry) stopLiveVoice();
    notify();
  });
  const entry: ActiveLiveVoice = {
    threadKey: input.threadKey,
    session,
    release: () => {
      appState.remove();
      unsubscribe();
      liveVoiceLevels.value = SILENT_LEVELS;
    },
  };
  active = entry;
  notify();
  await session.start(input.thread);
}

export function stopLiveVoice() {
  const current = active;
  if (!current) return;
  active = null;
  current.release();
  current.session.stop();
  notify();
}

export function liveVoiceThreadKey() {
  return active?.threadKey ?? null;
}

export function setLiveVoiceMuted(muted: boolean) {
  active?.session.setMuted(muted);
}

/** Keeps the live session told about its thread's replies and run state. */
export function syncLiveVoiceThread(threadKey: string, thread: LiveVoiceThread) {
  if (active?.threadKey === threadKey) active.session.updateThread(thread);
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
    active?.threadKey === threadKey ? active.session.getSnapshot() : OFF,
  );
}

/** Where the unread rest of reply `messageId` starts, when the user talked over it. */
export function useLiveVoiceInterruption(threadKey: string, messageId: string) {
  return useSyncExternalStore(subscribe, () => interrupted.get(`${threadKey}:${messageId}`));
}
