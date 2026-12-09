import { NativeModule, requireOptionalNativeModule, type EventSubscription } from "expo";
import { msg } from "gt-react-native";
import { m } from "../../i18n/messages";
import {
  acquireAudioSession,
  activateAudioSession,
  releaseAudioSession,
} from "../../lib/audioSession";
import { createVoiceRecordingPermission } from "../voice-input/voiceRecordingPermission";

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

function decodePcm(base64: string): Int16Array {
  const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
  return new Int16Array(bytes.buffer, 0, bytes.byteLength >> 1);
}

/**
 * Echo-cancelled 16 kHz mono microphone for Live voice. It owns the audio session for recording
 * and playback together, so replies play while the microphone listens for barge-in.
 */
export function createLiveAudioSource(options: {
  readonly backgroundAudio: boolean;
  /** Another recorder, a call, or a lost route ended capture without stop(). */
  readonly onInterrupted: (error: Error) => void;
}) {
  let stopCurrent: (() => void) | null = null;
  return {
    async start(onPcm16k: (chunk: Int16Array) => void): Promise<void> {
      stopCurrent?.();
      if (!native?.startLivePcm) throw new Error(m(msg("Live voice is not available here.")));
      const module = native;
      const permission = createVoiceRecordingPermission(() => {});
      try {
        const { granted } = await permission.requestPermission();
        if (!granted) throw new Error(m(msg("Allow microphone access to use Live voice.")));
      } finally {
        permission.dispose();
      }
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
        !(await activateAudioSession(token, { backgroundPlayback: options.backgroundAudio })) ||
        stopped
      ) {
        stop();
        throw new Error(m(msg("Another app or recording took the microphone.")));
      }
      subscriptions = [
        module.addListener("onLivePcm", ({ pcm }) => {
          if (!stopped) onPcm16k(decodePcm(pcm));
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
    stop(): void {
      stopCurrent?.();
    },
  };
}
