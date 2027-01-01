import {
  createRealtimeSession,
  createVoiceAudioStats,
  type SendVoiceMessage,
  type LiveVoiceSnapshot,
  type LiveVoiceThread,
} from "@t3tools/client-runtime/live-voice";
import type { PreparedConnection } from "@t3tools/client-runtime/connection";
import { getEnvironmentSpeechStreamUrl } from "@t3tools/client-runtime/voice-input";
import { useSyncExternalStore } from "react";

import { isElectron } from "../env";
import { isMacPlatform } from "../lib/utils";
import { chooseRecordingMicrophone } from "./browserMicrophones";
import { watchMutedSpeech } from "./mutedSpeech";
import { readAloudController } from "./readAloud";
import { requestMicrophone } from "./requestMicrophone";
import { runEnvironmentSpeech } from "./runEnvironmentSpeech";

type ActiveLiveVoice = {
  readonly threadKey: string;
  readonly session: ReturnType<typeof createRealtimeSession>;
  readonly player: HTMLAudioElement;
};

let active: ActiveLiveVoice | null = null;
const listeners = new Set<() => void>();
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
  readAloudController.setAssistantPlaying(
    Boolean(active?.session.getSnapshot().assistantPlaying && !active.player.muted),
  );
  for (const listener of listeners) listener();
};

const audiblePlayback = (player: HTMLAudioElement) =>
  !player.muted && !player.paused && player.srcObject instanceof MediaStream
    ? player.srcObject
    : null;

/** The assistant's audio in the thread's call, without cues, or null while the speaker is off. */
export const liveVoicePlayback = (threadKey: string) =>
  active?.threadKey === threadKey ? audiblePlayback(active.player) : null;

/** Keeps a live session told about its thread's replies and run state. */
export function syncLiveVoiceThread(threadKey: string, thread: LiveVoiceThread) {
  latestThreads.set(threadKey, thread);
  if (active?.threadKey === threadKey) active.session.updateThread(thread);
}

export function forgetLiveVoiceThread(threadKey: string) {
  latestThreads.delete(threadKey);
}

/** A call the user asked for: the voice opens with its reason and summary. */
export type LiveVoiceCallback = {
  readonly reason: string;
  readonly summary: string;
  /** The call is live and the voice host has the reason and summary. */
  readonly connected: () => void;
  readonly ended: () => void;
};

export type LiveVoiceStartInput = {
  readonly callback?: LiveVoiceCallback | undefined;
  readonly threadKey: string;
  readonly prepared: PreparedConnection;
  readonly send: SendVoiceMessage;
  readonly onError: (message: string) => void;
};

export function startLiveVoice(input: LiveVoiceStartInput) {
  stopLiveVoice();
  const player = new Audio();
  const session = createRealtimeSession({
    voiceCallbacks: true,
    ...(input.callback && {
      callbackContext: { reason: input.callback.reason, summary: input.callback.summary },
      onListening: input.callback.connected,
    }),
    ...(isElectron && isMacPlatform(navigator.platform) && { transferFrom: "mac" }),
    threadKey: input.threadKey,
    url: () => runEnvironmentSpeech(getEnvironmentSpeechStreamUrl(input.prepared)),
    send: input.send,
    async connect(events, signal) {
      const mic = await chooseRecordingMicrophone();
      signal.throwIfAborted();
      const stream = await requestMicrophone(mic, signal, true);
      const pc = new RTCPeerConnection();
      const monitoring = new AbortController();
      const report = (name: string) => {
        if (!monitoring.signal.aborted) events.audio?.({ [name]: 1 });
      };
      const sample = createVoiceAudioStats();
      let polling = false;
      const timer = setInterval(() => {
        if (polling || !player.srcObject) return;
        polling = true;
        void pc
          .getStats()
          .then((stats) => {
            if (monitoring.signal.aborted) return;
            stats.forEach((row) => {
              if (row.type === "media-playout") {
                const metrics = sample(row);
                if (
                  metrics.synthesizedSamplesMs !== undefined ||
                  metrics.synthesizedSamplesEvents !== undefined
                )
                  events.audio?.(metrics);
              } else if (row.type === "inbound-rtp" && row.kind === "audio") {
                const metrics = sample(row);
                if (player.muted) metrics.speakerMuted = 1;
                if (player.paused) metrics.paused = 1;
                events.audio?.(metrics);
              }
            });
          })
          .catch(() => report("statsError"))
          .finally(() => {
            polling = false;
          });
      }, 1000);
      const options = { signal: monitoring.signal };
      for (const name of ["playing", "waiting", "stalled", "error", "pause"])
        player.addEventListener(name, () => report(name), options);
      navigator.mediaDevices.addEventListener(
        "devicechange",
        () => report("deviceChange"),
        options,
      );
      let cue: HTMLAudioElement | undefined;
      let cueSource: Uint8Array<ArrayBuffer> | undefined;
      const playCue = (wav: Uint8Array<ArrayBuffer>) => {
        if (player.muted) return;
        if (!cue || cueSource !== wav) {
          if (cue) {
            cue.pause();
            URL.revokeObjectURL(cue.src);
          }
          cue = new Audio(URL.createObjectURL(new Blob([wav], { type: "audio/wav" })));
          cueSource = wav;
        }
        cue.volume = player.volume;
        cue.currentTime = 0;
        void cue.play().catch(() => {});
      };
      const stopThinkingCue = () => cue?.pause();
      player.addEventListener(
        "volumechange",
        () => {
          if (player.muted) stopThinkingCue();
        },
        options,
      );
      let stopMutedSpeech: (() => void) | undefined;
      const listenWhileMuted = (muted: boolean) => {
        stopMutedSpeech?.();
        stopMutedSpeech = undefined;
        const track = stream.getAudioTracks()[0];
        const { onMutedSpeech } = events;
        if (!muted || !track || !onMutedSpeech) return;
        try {
          stopMutedSpeech = watchMutedSpeech({
            track,
            speaker: () => audiblePlayback(player),
            cuePlaying: () => cue?.paused === false,
            onSpeech: onMutedSpeech,
          });
        } catch {
          // The hint is optional. Mute must work in a browser that cannot open another audio context.
        }
      };
      const close = (hangUpCue?: Uint8Array<ArrayBuffer>) => {
        listenWhileMuted(false);
        if (cue) {
          cue.pause();
          URL.revokeObjectURL(cue.src);
        }
        monitoring.abort();
        clearInterval(timer);
        pc.close();
        stream.getTracks().forEach((t) => t.stop());
        player.pause();
        player.srcObject = null;
        if (!hangUpCue || player.muted) return;
        // Nothing of the call is left to leak, so this element plays on by itself.
        const last = new Audio(URL.createObjectURL(new Blob([hangUpCue], { type: "audio/wav" })));
        const revoke = () => URL.revokeObjectURL(last.src);
        last.volume = player.volume;
        last.addEventListener("ended", revoke, { once: true });
        void last.play().catch(revoke);
      };
      try {
        let outputSilent = false;
        pc.ontrack = (e) => {
          if (e.track.kind === "audio") e.track.enabled = !outputSilent;
          e.track.addEventListener("mute", () => report("trackMute"), options);
          e.track.addEventListener("unmute", () => report("trackUnmute"), options);
          player.srcObject = new MediaStream([e.track]);
          void player.play().catch(events.disconnected);
        };
        pc.onconnectionstatechange = () => {
          if (pc.connectionState === "connected") {
            events.unstable?.(false);
            events.connected();
          }
          if (pc.connectionState === "disconnected") events.unstable?.(true);
          if (pc.connectionState === "failed") {
            report("peerFailed");
            events.disconnected();
          }
        };
        const channel = pc.createDataChannel("oai-events");
        channel.onmessage = (e) => events.data(e.data);
        for (const track of stream.getAudioTracks()) pc.addTrack(track, stream);
        const offer = await pc.createOffer();
        if (!offer.sdp) throw new Error("No voice offer");
        await pc.setLocalDescription(offer);
        return {
          offer: offer.sdp,
          // The remote element may still be waiting for the first incoming audio packet.
          playReadyCue: playCue,
          playThinkingCue(wav) {
            if (!player.paused && player.srcObject) playCue(wav);
          },
          stopThinkingCue,
          answer: (sdp) => pc.setRemoteDescription({ type: "answer", sdp }),
          mute: (muted) => {
            for (const t of stream.getAudioTracks()) t.enabled = !muted;
            listenWhileMuted(muted);
          },
          silenceOutput: (silent) => {
            outputSilent = silent;
            for (const { track } of pc.getReceivers()) {
              if (track.kind === "audio") track.enabled = !silent;
            }
          },
          close,
        };
      } catch (e) {
        close();
        throw e;
      }
    },
  });
  const entry = { threadKey: input.threadKey, session, player };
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
    if (snapshot.state === "off") {
      if (active === entry) active = null;
      input.callback?.ended();
    }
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

/** Tells a call that is on in the thread why it was to be called. False when none can take it. */
export function notifyLiveVoiceCallback(
  threadKey: string,
  callback: { readonly id: string; readonly reason: string; readonly summary: string },
) {
  return active?.threadKey === threadKey && active.session.notifyCallback(callback);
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
    active?.threadKey === threadKey ? active.session.getSnapshot() : OFF,
  );
}

export function useVoiceSpeakerMuted() {
  return useSyncExternalStore(subscribe, () => active?.player.muted ?? false);
}

export function toggleVoiceSpeaker() {
  if (!active) return;
  active.player.muted = !active.player.muted;
  notify();
}

/** Where the unread rest of reply `messageId` starts, when the user talked over it. */
export function useLiveVoiceInterruption(threadKey: string, messageId: string) {
  return useSyncExternalStore(subscribe, () => interrupted.get(`${threadKey}:${messageId}`));
}

// Composers that can start a live session, by thread, for the header toggle and command palette.
type LiveVoiceStarter = (callback?: LiveVoiceCallback) => void;
const starters = new Map<string, LiveVoiceStarter>();

export function registerLiveVoiceStarter(threadKey: string, start: LiveVoiceStarter) {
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

/** Stops the thread's live session, or starts one from its composer. */
export function toggleLiveVoice(threadKey: string) {
  if (active?.threadKey === threadKey) stopLiveVoice();
  else starters.get(threadKey)?.();
}

/** Resolves true once the thread's composer can start a call, or false when `signal` aborts. */
export function waitForLiveVoiceStarter(threadKey: string, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const settle = () => {
      const ready = starters.has(threadKey);
      if (!ready && !signal.aborted) return;
      unsubscribe();
      signal.removeEventListener("abort", settle);
      resolve(ready && !signal.aborted);
    };
    const unsubscribe = subscribe(settle);
    signal.addEventListener("abort", settle);
    settle();
  });
}

/** Starts the thread's call from its composer, and never replaces a call that is on. */
export function startRegisteredLiveVoice(threadKey: string, callback?: LiveVoiceCallback): boolean {
  if (active) return false;
  starters.get(threadKey)?.(callback);
  return liveVoiceThreadKey() === threadKey;
}
