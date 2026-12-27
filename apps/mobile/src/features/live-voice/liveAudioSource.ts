import type { LiveVoiceAudioSource } from "@t3tools/client-runtime/live-voice";
import { NativeModule, requireOptionalNativeModule, type EventSubscription } from "expo";
import { msg } from "gt-react-native";
import type { MessageResolver } from "../../i18n/messages";
import {
  acquireAudioSession,
  activateAudioSession,
  releaseAudioSession,
} from "../../lib/audioSession";

type LivePcmEvents = {
  onLivePcm: (event: { readonly pcm: string }) => void;
  onLivePcmError: (event: { readonly message: string | null }) => void;
};

declare class LivePcmModule extends NativeModule<LivePcmEvents> {
  startLivePcm(): Promise<void>;
  stopLivePcm(): Promise<void>;
}

const native = requireOptionalNativeModule<LivePcmModule>("T3VoiceTranscription");

export function isLiveAudioAvailable(): boolean {
  return typeof native?.startLivePcm === "function";
}

/** Native int16 PCM as the `/ws/voice` float samples, with its RMS level in [0, 1]. */
function decodePcm(base64: string) {
  const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
  const samples = new Int16Array(bytes.buffer, 0, bytes.byteLength >> 1);
  const pcm = new Float32Array(samples.length);
  let power = 0;
  for (let index = 0; index < samples.length; index++) {
    const sample = samples[index]! / 32768;
    pcm[index] = sample;
    power += sample * sample;
  }
  return { pcm, level: samples.length ? Math.sqrt(power / samples.length) : 0 };
}

/**
 * Echo-cancelled 16 kHz mono microphone for Live voice. It owns the audio session for recording
 * and playback together, so replies play while the microphone listens for barge-in. The caller
 * holds microphone permission.
 */
export function createLiveAudioSource(options: {
  readonly backgroundAudio: () => boolean;
  /** RMS of each chunk in [0, 1], for the level meter. */
  readonly onLevel: (level: number) => void;
  /** Another recorder, a call, or a lost route ended capture without stop(). */
  readonly onInterrupted: (error: Error) => void;
  readonly resolve: MessageResolver;
}): LiveVoiceAudioSource {
  const m = options.resolve;
  let stopCurrent: (() => void) | null = null;
  return {
    async start(onPcm16k) {
      stopCurrent?.();
      if (!native?.startLivePcm) throw new Error(m(msg("Live voice is not available here.")));
      const module = native;
      let subscriptions: EventSubscription[] = [];
      let stopped = false;
      const interrupt = (error: Error) => {
        if (stopped) return;
        stop();
        options.onInterrupted(error);
      };
      const token = acquireAudioSession("live", () =>
        interrupt(new Error(m(msg("Another app or recording took the microphone.")))),
      );
      const stop = () => {
        if (stopped) return;
        stopped = true;
        if (stopCurrent === stop) stopCurrent = null;
        for (const subscription of subscriptions) subscription.remove();
        subscriptions = [];
        // Stop native capture before the session drops its voice-chat category.
        void module
          .stopLivePcm()
          .catch(() => {})
          .finally(() => releaseAudioSession(token))
          .catch(() => {});
      };
      stopCurrent = stop;
      if (
        !(await activateAudioSession(token, { backgroundPlayback: options.backgroundAudio() })) ||
        stopped
      ) {
        stop();
        throw new Error(m(msg("Another app or recording took the microphone.")));
      }
      subscriptions = [
        module.addListener("onLivePcm", (event) => {
          if (stopped) return;
          const { pcm, level } = decodePcm(event.pcm);
          options.onLevel(level);
          onPcm16k(pcm);
        }),
        module.addListener("onLivePcmError", ({ message }) =>
          interrupt(new Error(message ?? m(msg("The microphone stopped.")))),
        ),
      ];
      try {
        await module.startLivePcm();
      } catch (error) {
        stop();
        throw error;
      }
    },
    stop() {
      stopCurrent?.();
    },
  };
}
