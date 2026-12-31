import type { PreparedConnection } from "@t3tools/client-runtime/connection";
import {
  createRealtimeSession,
  type SendVoiceMessage,
  type LiveVoiceSession,
  type LiveVoiceSnapshot,
  type LiveVoiceThread,
} from "@t3tools/client-runtime/live-voice";
import { getEnvironmentSpeechStreamUrl } from "@t3tools/client-runtime/voice-input";
import { mediaDevices, RTCPeerConnection } from "react-native-webrtc";
import type { ReadAloudSettings } from "@t3tools/contracts/readAloud";

import { requireOptionalNativeModule } from "expo";
import Constants from "expo-constants";
import { listenForMineRestart, type SubscribeRestart } from "./mineRestart";
import { randomUUID } from "expo-crypto";
import * as Haptics from "expo-haptics";
import { msg } from "gt-react-native";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { makeMutable } from "react-native-reanimated";

import type { MessageResolver } from "../../i18n/messages";
import { readAloudController } from "../read-aloud/playback";
import { runSpeech } from "../voice-input/voiceDestination";
import { VOICE_WAVEFORM_SAMPLE_COUNT } from "../voice-input/voiceInputMetering";
import { createVoiceRecordingPermission } from "../voice-input/voiceRecordingPermission";
import {
  watchVoiceCallback,
  type VoiceCallbackModule,
  type VoiceCallbackWatch,
} from "./voiceCallback";

const callAudio = requireOptionalNativeModule<
  VoiceCallbackModule & {
    setLiveVoiceAudio?: (enabled: boolean) => Promise<void>;
  }
>("T3VoiceTranscription");

type ActiveLiveVoice = {
  readonly threadKey: string;
  readonly session: LiveVoiceSession;
  readonly release: () => void;
};

let active: ActiveLiveVoice | null = null;
let callback: { restarting: boolean; threadKey: string; clear: () => void } | null = null;

export function clearVoiceCallback(threadKey?: string, disconnect = false) {
  if (disconnect && callback?.restarting) return;
  if (!callback || (threadKey && callback.threadKey !== threadKey)) return;
  const current = callback;
  callback = null;
  current.clear();
}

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

export type LiveVoiceStartInput = VoiceCallbackWatch & {
  readonly environmentId: string;
  readonly callback?: true;
  readonly threadKey: string;
  readonly prepared: PreparedConnection;
  readonly readAloudSettings: () => ReadAloudSettings;
  readonly thread: LiveVoiceThread;
  readonly send: SendVoiceMessage;
  readonly onError: (message: string) => void;
  readonly resolve: MessageResolver;
};

export async function startLiveVoice(input: LiveVoiceStartInput) {
  stopLiveVoice();
  if (!input.callback) clearVoiceCallback();
  let connected = false;
  let restart: SubscribeRestart | undefined;
  let leave: (() => void) | undefined;
  // One voice at a time: a reply being read aloud would talk over the conversation.
  readAloudController.stop();
  liveVoiceLevels.value = SILENT_LEVELS;
  const session = createRealtimeSession({
    ...(input.callback && { callback: true }),
    threadKey: input.threadKey,
    url: () => runSpeech(getEnvironmentSpeechStreamUrl(input.prepared)),
    send: input.send,
    onListening() {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    },
    level(level) {
      liveVoiceLevels.value = [...liveVoiceLevels.value.slice(1), level];
    },
    async connect(events, signal) {
      const permission = createVoiceRecordingPermission(() => {});
      try {
        if (!(await permission.requestPermission()).granted)
          throw new Error(input.resolve(msg("Allow microphone access to use Live voice.")));
      } finally {
        permission.dispose();
      }
      if (signal.aborted) throw new Error("Cancelled");
      const stream = await mediaDevices.getUserMedia({ audio: true, video: false });
      const pc = new RTCPeerConnection({});
      const close = () => {
        void callAudio?.setLiveVoiceAudio?.(false).catch(() => {});
        pc.close();
        stream.release();
      };
      try {
        let outputSilent = false;
        const updateOutput = () => {
          for (const { track } of pc.getReceivers()) {
            if (track?.kind === "audio") track.enabled = !outputSilent;
          }
        };
        pc.ontrack = updateOutput;
        let configuring = false;
        pc.onconnectionstatechange = () => {
          if (signal.aborted) return;
          if (pc.connectionState === "connected" && !configuring) {
            configuring = true;
            void Promise.resolve(callAudio?.setLiveVoiceAudio?.(true))
              .catch(() => {})
              .then(() => {
                if (!signal.aborted) events.connected();
              });
          }
          if (pc.connectionState === "failed" || pc.connectionState === "disconnected")
            events.disconnected();
        };
        const channel = pc.createDataChannel("oai-events");
        channel.onmessage = (e) => {
          if ("data" in e) events.data(e.data);
        };
        for (const track of stream.getAudioTracks()) pc.addTrack(track, stream);
        const offer = await pc.createOffer();
        if (!offer.sdp) throw new Error("No voice offer");
        await pc.setLocalDescription(offer);
        return {
          offer: offer.sdp,
          answer: (sdp) => pc.setRemoteDescription({ type: "answer", sdp }),
          mute: (muted) => {
            for (const t of stream.getAudioTracks()) t.enabled = !muted;
          },
          silenceOutput: (silent) => {
            outputSilent = silent;
            updateOutput();
          },
          close,
        };
      } catch (e) {
        close();
        throw e;
      }
    },
  });
  const appState = AppState.addEventListener("change", (state) => {
    if (state === "background" && !input.readAloudSettings().backgroundPlayback) stopLiveVoice();
  });
  let reportedError: string | null = null;
  const unsubscribe = session.subscribe(() => {
    const snapshot = session.getSnapshot();
    if (snapshot.state === "listening" && !connected) {
      connected = true;
      const config = Constants.expoConfig;
      if (config?.ios?.bundleIdentifier === "com.gruckion.t3code" && callAudio?.showVoiceCallback) {
        leave = listenForMineRestart(config.updates?.url, input.environmentId, (subscribe) => {
          if (active !== entry) return;
          restart = subscribe;
          stopLiveVoice();
        });
      }
    }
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
      clearVoiceCallback();
      if (connected && typeof callAudio?.showVoiceCallback === "function") {
        callback = {
          restarting: Boolean(restart),
          threadKey: input.threadKey,
          clear: watchVoiceCallback({
            native: callAudio,
            ...(restart && { restart }),
            uuid: randomUUID,
            subscribeThread: input.subscribeThread,
            answer: input.answer,
            stop: stopLiveVoice,
            mute: setLiveVoiceMuted,
          }),
        };
      }
      leave?.();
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
