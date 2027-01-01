import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { receiveServerCallbacks, type CallbackAnswer } from "./serverCallback";
import type { PreparedConnection } from "@t3tools/client-runtime/connection";
import {
  createRealtimeSession,
  watchVoiceAudio,
  type SendVoiceMessage,
  type LiveVoiceSnapshot,
  type LiveVoiceThread,
} from "@t3tools/client-runtime/live-voice";
import { getEnvironmentSpeechStreamUrl } from "@t3tools/client-runtime/voice-input";
import { mediaDevices, RTCPeerConnection } from "react-native-webrtc";
import type { ReadAloudSettings } from "@t3tools/contracts/readAloud";

import { callAudio, holdVoiceAudioRoute } from "./voiceAudioRoute";
import { createAudioPlayer } from "expo-audio";
import Constants from "expo-constants";
import { File, Paths } from "expo-file-system";
import { createHangUp, createVoiceCuePlayer } from "./livePlayer";
import {
  placeSiriCall,
  showLiveVoiceCall,
  syncCallMute,
  type LiveVoiceSystemCall,
} from "./liveVoiceCall";
import { readMicrophoneEnergy, watchMutedSpeech } from "./mutedSpeech";
import { readPlaybackLevel, watchPlaybackLevel } from "./playbackLevel";
import { listenForMineRestart, type SubscribeRestart } from "./mineRestart";
import { randomUUID } from "expo-crypto";
import * as Haptics from "expo-haptics";
import { msg } from "gt-react-native";
import { useSyncExternalStore } from "react";
import { AppState, PermissionsAndroid, Platform } from "react-native";

import type { MessageResolver } from "../../i18n/messages";
import { holdAudioSessionForCall } from "../../lib/audioSession";
import { readAloudController } from "../read-aloud/playback";
import { runSpeech } from "../voice-input/voiceDestination";
import { createVoiceRecordingPermission } from "../voice-input/voiceRecordingPermission";
import { watchVoiceCallback, type CallbackStatus, type VoiceCallbackWatch } from "./voiceCallback";

const callbackModule =
  typeof callAudio?.showVoiceCallback === "function" &&
  typeof callAudio.endVoiceCallback === "function" &&
  typeof callAudio.addListener === "function"
    ? callAudio
    : null;

const androidCall = {
  // Android asks for this permission from version 13 (API 33).
  askForNotifications: async () => {
    if (Number(Platform.Version) >= 33)
      await PermissionsAndroid.request("android.permission.POST_NOTIFICATIONS");
  },
  isVisible: () => AppState.currentState === "active",
  onVisible: (listener: () => void) =>
    AppState.addEventListener("change", (state) => {
      if (state === "active") listener();
    }),
};

type ActiveLiveVoice = {
  readonly threadKey: string;
  readonly session: ReturnType<typeof createRealtimeSession>;
  readonly stop: (cue: boolean) => void;
  readonly playbackLevel: () => Promise<number>;
  /** Mute from the app, or from the system call UI. */
  readonly mute: (muted: boolean, system: boolean) => void;
};

let active: ActiveLiveVoice | null = null;
// The call that plays its hang-up cue. It holds the system call and audio until the cue ends.
let ending: ReturnType<typeof createHangUp> | undefined;
// Cancels the Siri call that waits for CallKit or the paired connection.
let cancelOpening: (() => void) | undefined;
let callback: { threadKey: string; watch: ReturnType<typeof watchVoiceCallback> } | null = null;

let receiver: ReturnType<typeof receiveServerCallbacks> | undefined;
let callbackHost: string | undefined;

export function installCallbackReceiver(
  environmentId: string,
  options: Pick<
    Parameters<typeof receiveServerCallbacks>[0],
    "post" | "ready" | "restorePush" | "answer" | "navigate" | "focusBlocked"
  >,
) {
  if (
    Platform.OS !== "ios" ||
    Constants.expoConfig?.ios?.bundleIdentifier !== "com.gruckion.t3code" ||
    !callbackModule
  )
    return;
  callbackHost = environmentId;
  const service = receiveServerCallbacks({
    ...options,
    native: callbackModule,
    foreground: () => AppState.currentState === "active",
    activeThread() {
      if (!active) return null;
      const ref = parseScopedThreadKey(active.threadKey);
      return ref?.environmentId === environmentId ? ref.threadId : "";
    },
    busy: () => !!ending || !!cancelOpening || !!callback?.watch.pending,
    clearPassiveWatch: () => clearVoiceCallback(),
    speak: (context) => active?.session.notifyCallback(context) ?? false,
    stop: stopFromSystem,
    mute: muteFromSystem,
  });
  receiver = service;
  return {
    poll: service.poll,
    dispose() {
      receiver = undefined;
      callbackHost = undefined;
      cancelOpening?.();
      service.dispose();
    },
  };
}

export function bindServerCallback(threadKey: string, answer: (answer: CallbackAnswer) => boolean) {
  if (!receiver) return;
  const thread = parseScopedThreadKey(threadKey);
  if (thread && thread.environmentId === callbackHost)
    return receiver.bind(thread.threadId, answer);
}

export function hasPendingVoiceCallback() {
  return !!ending || !!cancelOpening || !!receiver?.pending || !!callback?.watch.pending;
}

export function clearVoiceCallback(threadKey?: string, disconnect = false) {
  // The ending call may still add a callback, which this must clear too.
  ending?.finish();
  if (!callback || (threadKey && callback.threadKey !== threadKey)) return;
  callback.watch.clear(threadKey ? (disconnect ? "disconnect" : "leave") : undefined);
}

// The voice socket is gone before CallKit reports its result. Keep only times and outcomes.
function reportCallback(status: CallbackStatus) {
  if (Constants.expoConfig?.ios?.bundleIdentifier !== "com.gruckion.t3code") return;
  const line = new Date().toISOString() + " " + status;
  queueMicrotask(() => {
    try {
      const file = new File(Paths.cache, "mine-voice-callback.log");
      const lines =
        file.exists && file.size > 0 ? file.textSync().trimEnd().split("\n").slice(-63) : [];
      file.writeSync([...lines, line, ""].join("\n"));
    } catch {
      // The cache can be unavailable while the phone is locked.
    }
  });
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

const notify = () => {
  for (const listener of listeners) listener();
};

export type LiveVoiceStartInput = VoiceCallbackWatch & {
  readonly environmentId: string;
  readonly callback?: true;
  readonly serverCall?: CallbackAnswer;
  /** A system call that already started, so this session must not start another one. */
  readonly systemCall?: LiveVoiceSystemCall;
  readonly threadKey: string;
  readonly prepared: PreparedConnection;
  readonly callbackStreamUrl?: () => Promise<string>;
  readonly readAloudSettings: () => ReadAloudSettings;
  readonly thread: LiveVoiceThread;
  readonly send: SendVoiceMessage;
  readonly onError: (message: string) => void;
  readonly resolve: MessageResolver;
};

export async function startLiveVoice(input: LiveVoiceStartInput) {
  cancelOpening?.();
  stopLiveVoice(false);
  ending?.finish();
  if (!input.callback) clearVoiceCallback();
  const hangUp = createHangUp();
  let playHangUpCue = true;
  let connected = false;
  let callbackRequested = false;
  let serverScheduled = false;
  let restart: SubscribeRestart | undefined;
  let leave: (() => void) | undefined;
  let systemCall = input.systemCall;
  let callMute: ReturnType<typeof syncCallMute> | undefined;
  let peer: RTCPeerConnection | undefined;
  const connectMute = (id: string, ready?: Promise<void>) => {
    callMute = syncCallMute({
      native: callAudio,
      id,
      ...(ready && { ready }),
      mute: (muted) => session.setMuted(muted),
    });
  };
  const callbackContext = input.serverCall?.context ?? callback?.watch.answeredContext;
  const accepted = input.serverCall?.accepted;
  const timing = input.serverCall?.timing;
  const session = createRealtimeSession({
    ...(accepted && { ringing: true }),
    ...(timing && { callbackTiming: timing }),
    ...(input.callback && { callback: true }),
    ...(callbackContext && { callbackContext }),
    ...(callbackHost === input.environmentId && {
      transferFrom: "iphone",
      onCallbackScheduled() {
        serverScheduled = true;
      },
    }),
    threadKey: input.threadKey,
    url:
      input.callbackStreamUrl ?? (() => runSpeech(getEnvironmentSpeechStreamUrl(input.prepared))),
    send: input.send,
    ...(callbackModule && {
      onCallbackRequest() {
        if (!connected || active !== entry) {
          reportCallback("request-refused");
          return false;
        }
        if (!callbackRequested) reportCallback("armed");
        callbackRequested = true;
        return true;
      },
    }),
    onListening() {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    },
    async connect(events, signal) {
      const requestMicrophone = async () => {
        const permission = createVoiceRecordingPermission(() => {});
        try {
          if (!(await permission.requestPermission()).granted)
            throw new Error(input.resolve(msg("Allow microphone access to use Live voice.")));
        } finally {
          permission.dispose();
        }
        if (signal.aborted) throw new Error("Cancelled");
      };
      if (!accepted) await requestMicrophone();
      // An answered callback already has its CallKit call. Without background audio, locking the
      // phone ends the call, so there is nothing to control there.
      if (!systemCall && !input.callback && input.readAloudSettings().backgroundPlayback) {
        systemCall = showLiveVoiceCall({
          native: callAudio,
          uuid: randomUUID,
          stop: stopFromSystem,
          mute: muteFromSystem,
          ...(Platform.OS === "android" && { android: androidCall }),
        });
        if (systemCall) {
          connectMute(systemCall.id, systemCall.ready);
          // The user can mute while the permission prompt is open.
          if (session.getSnapshot().muted) callMute?.fromApp(true);
          await systemCall.ready;
        }
        if (signal.aborted) throw new Error("Cancelled");
      }
      const openMic = () =>
        mediaDevices.getUserMedia({ audio: true, video: false }).catch((error: unknown) => {
          if (error instanceof Error) {
            if (error.name === "NotReadableError")
              throw new Error(input.resolve(msg("Another app or recording took the microphone.")), {
                cause: error,
              });
            if (error.name === "AbortError" && !signal.aborted)
              throw new Error(input.resolve(msg("The microphone stopped.")), { cause: error });
          }
          throw error;
        });
      let stream = accepted ? undefined : await openMic();
      if (stream && timing) timing.micAttachedAt = Date.now();
      if (signal.aborted) {
        stream?.release();
        throw new Error("Cancelled");
      }
      const pc = new RTCPeerConnection({});
      peer = pc;
      const ready = createVoiceCuePlayer(createAudioPlayer);
      const thinking = createVoiceCuePlayer(createAudioPlayer);
      const last = createVoiceCuePlayer(createAudioPlayer);
      const releaseHold = Platform.OS === "ios" ? holdAudioSessionForCall() : undefined;
      let route: ReturnType<typeof holdVoiceAudioRoute> | undefined;
      let cueUntil = 0;
      let stopMutedSpeech: (() => void) | undefined;
      let stopAudioStats: (() => void) | undefined;
      const listenWhileMuted = (muted: boolean) => {
        stopMutedSpeech?.();
        stopMutedSpeech = undefined;
        const sender = pc.getSenders().find(({ track }) => track?.kind === "audio");
        const { onMutedSpeech } = events;
        if (!muted || !sender || !onMutedSpeech) return;
        stopMutedSpeech = watchMutedSpeech({
          measure: async () => readMicrophoneEnergy(await sender.getStats()),
          ignore: () =>
            AppState.currentState !== "active" ||
            Date.now() < cueUntil ||
            session.getSnapshot().assistantPlaying === true ||
            session.getSnapshot().state === "speaking",
          onSpeech: onMutedSpeech,
        });
      };
      let stopProbe: (() => void) | undefined;
      const close = () => {
        stopProbe?.();
        listenWhileMuted(false);
        stopAudioStats?.();
        peer = undefined;
        route?.release();
        try {
          pc.close();
          stream?.release();
        } finally {
          ready.release();
          thinking.release();
          last.release();
          releaseHold?.();
        }
      };
      try {
        let micReady = !!stream;
        let outputSilent = false;
        const updateOutput = () => {
          for (const { track } of pc.getReceivers()) {
            if (track?.kind === "audio") track.enabled = micReady && !outputSilent;
          }
        };
        pc.ontrack = updateOutput;
        const updateConnection = () => {
          if (signal.aborted) return;
          if (pc.connectionState === "connected") {
            if (timing) timing.peerConnectedAt ??= Date.now();
            events.unstable?.(false);
          }
          if (pc.connectionState === "connected" && micReady && !route) {
            stopAudioStats = watchVoiceAudio(
              () => pc.getStats(),
              (metrics) => events.audio?.(metrics),
            );
            route = holdVoiceAudioRoute();
            // ICE can connect with the audio unit off. CallKit grants the mic after fulfillment.
            const activation =
              openCallId && callbackModule?.voiceCallbackMediaConnected
                ? callbackModule.voiceCallbackMediaConnected(openCallId)
                : undefined;
            void Promise.all([route.ready, activation]).then(
              () => {
                if (signal.aborted) return;
                if (timing) timing.audioActiveAt = Date.now();
                events.connected();
                if (!timing || signal.aborted) return;
                // Sample only the remote receiver. A local cue or mic noise cannot satisfy this.
                const deadline = setTimeout(() => stopProbe?.(), 8000);
                const stop = watchPlaybackLevel(
                  async () => {
                    const audio = pc.getReceivers().find((r) => r.track?.kind === "audio");
                    return audio ? readPlaybackLevel(await audio.getStats()) : 0;
                  },
                  (level) => {
                    if (level <= 0) return;
                    stopProbe?.();
                    events.audio?.({ firstRemoteLevelAt: Date.now() });
                  },
                );
                stopProbe = () => {
                  clearTimeout(deadline);
                  stop();
                  stopProbe = undefined;
                };
              },
              () => {
                if (!signal.aborted) events.disconnected();
              },
            );
          }
          if (pc.connectionState === "disconnected") events.unstable?.(true);
          if (pc.connectionState === "failed") {
            events.audio?.({ peerFailed: 1 });
            events.disconnected();
          }
        };
        pc.onconnectionstatechange = updateConnection;
        const channel = pc.createDataChannel("oai-events");
        channel.onmessage = (e) => {
          if ("data" in e) events.data(e.data);
        };
        // A trackless sender lets ICE start without requesting or capturing microphone audio.
        const sender = accepted
          ? pc.addTransceiver("audio", { direction: "sendrecv" }).sender
          : undefined;
        if (stream) for (const track of stream.getAudioTracks()) pc.addTrack(track, stream);
        const offer = await pc.createOffer();
        if (!offer.sdp) throw new Error("No voice offer");
        await pc.setLocalDescription(offer);
        if (accepted && sender) {
          void accepted
            .then(async (answered) => {
              if (!answered || signal.aborted) return;
              await requestMicrophone();
              const opened = await openMic();
              if (signal.aborted) return opened.release();
              stream = opened;
              const track = opened.getAudioTracks()[0];
              if (!track) throw new Error("No audio track");
              track.enabled = !session.getSnapshot().muted;
              await sender.replaceTrack(track);
              if (signal.aborted) return;
              if (sender.track?.id !== track.id) throw new Error("Microphone attachment failed");
              micReady = true;
              if (timing) timing.micAttachedAt = Date.now();
              listenWhileMuted(session.getSnapshot().muted);
              updateOutput();
              updateConnection();
            })
            .catch(() => {
              if (!signal.aborted) events.disconnected();
            });
        }
        return {
          offer: offer.sdp,
          prepareReadyCue: ready.prepare,
          prepareHangUpCue: last.prepare,
          playReadyCue: ready.play,
          playThinkingCue(wav) {
            // The cue lasts 560 ms and can start late.
            cueUntil = Date.now() + 1000;
            void thinking.play(wav);
          },
          stopThinkingCue: thinking.stop,
          answer: (sdp) => pc.setRemoteDescription({ type: "answer", sdp }),
          mute: (muted) => {
            for (const t of stream?.getAudioTracks() ?? []) t.enabled = !muted;
            listenWhileMuted(muted);
          },
          silenceOutput: (silent) => {
            outputSilent = silent;
            updateOutput();
          },
          close(hangUpCue) {
            if (!hangUpCue || !playHangUpCue) return close();
            listenWhileMuted(false);
            for (const track of stream?.getAudioTracks() ?? []) track.enabled = false;
            outputSilent = true;
            updateOutput();
            ending = hangUp;
            hangUp.hold();
            void last.play(hangUpCue);
            hangUp.after(() => {
              try {
                close();
              } catch {
                // The call is already silent and reported as ended.
              }
            });
          },
        };
      } catch (e) {
        close();
        throw e;
      }
    },
  });
  const answeredId = input.serverCall
    ? input.serverCall.context.id
    : input.callback && callback?.watch.answeredId;
  const openCallId = systemCall?.id ?? answeredId;
  if (openCallId) connectMute(openCallId);
  const appState = AppState.addEventListener("change", (state) => {
    if (state === "background" && !input.readAloudSettings().backgroundPlayback)
      stopLiveVoice(false);
  });
  let reportedError: string | null = null;
  const unsubscribe = session.subscribe(() => {
    const snapshot = session.getSnapshot();
    readAloudController.setAssistantPlaying(Boolean(snapshot.assistantPlaying));
    if (snapshot.state === "listening" && !connected) {
      connected = true;
      input.serverCall?.connected();
      reportCallback(input.callback ? "callback-connected" : "manual-connected");
      const config = Constants.expoConfig;
      if (config?.ios?.bundleIdentifier === "com.gruckion.t3code" && callbackModule) {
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
    async playbackLevel() {
      const receiver = peer?.getReceivers().find(({ track }) => track?.kind === "audio");
      return receiver ? readPlaybackLevel(await receiver.getStats()) : 0;
    },
    mute(muted, system) {
      if (!callMute) session.setMuted(muted);
      else if (system) callMute.fromSystem(muted);
      else callMute.fromApp(muted);
    },
    stop(cue) {
      playHangUpCue = cue;
      callMute?.release();
      appState.remove();
      unsubscribe();
      session.stop();
      hangUp.after(release);
    },
  };
  function release() {
    if (ending === hangUp) ending = undefined;
    // End this call before a callback can present the next one.
    systemCall?.release();
    clearVoiceCallback();
    if (connected && !callbackModule) reportCallback("unavailable");
    input.serverCall?.ended();
    if (connected && callbackModule && (!serverScheduled || restart || callbackRequested)) {
      callback = {
        threadKey: input.threadKey,
        watch: watchVoiceCallback({
          report: reportCallback,
          focusMessage: input.resolve(
            msg("Focus blocked the callback. Turn off Focus and request another call."),
          ),
          onError: input.onError,
          onFinish: () => {
            callback = null;
          },
          native: callbackModule,
          requested: callbackRequested,
          ...(restart && { restart }),
          uuid: randomUUID,
          subscribeThread: input.subscribeThread,
          answer: input.answer,
          stop: stopFromSystem,
          mute: muteFromSystem,
        }),
      };
    }
    leave?.();
  }
  active = entry;
  notify();
  await session.start(input.thread);
}

/** Starts a call for a Siri request without the app on screen. */
export function startSiriCall(
  input: Pick<
    Parameters<typeof placeSiriCall<PreparedConnection>>[0],
    "id" | "resume" | "adopt" | "ringBack"
  >,
) {
  return placeSiriCall({
    ...input,
    native: callAudio,
    busy: () => active !== null || hasPendingVoiceCallback(),
    onOpening(cancel) {
      cancelOpening = cancel;
      // A reply watch must not ring over the new call.
      if (cancel) clearVoiceCallback();
    },
    stop: stopFromSystem,
    mute: muteFromSystem,
  });
}

export function stopLiveVoice(cue = true) {
  const current = active;
  if (!current) return;
  active = null;
  current.stop(cue);
  readAloudController.setAssistantPlaying(false);
  notify();
}

/** The system call UI already took the audio session, so no cue can play. */
function stopFromSystem() {
  stopLiveVoice(false);
}

export function liveVoiceThreadKey() {
  return active?.threadKey ?? null;
}

/** How loud the assistant's voice plays now, in [0, 1]. Zero while nobody can see it. */
export async function liveVoicePlaybackLevel(threadKey: string) {
  if (active?.threadKey !== threadKey || AppState.currentState !== "active") return 0;
  return active.playbackLevel();
}

export function setLiveVoiceMuted(muted: boolean) {
  active?.mute(muted, false);
}

function muteFromSystem(muted: boolean) {
  active?.mute(muted, true);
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
