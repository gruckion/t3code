import type { LiveVoiceClip, LiveVoicePlayer } from "@t3tools/client-runtime/live-voice";
import * as Base64 from "effect/encoding/Base64";
import { createAudioPlayer, type AudioPlayer } from "expo-audio";
import { disposeAudioPlayer, pauseAudioPlayer } from "../../lib/audioSession";

type QueuedSpeech = { readonly player: AudioPlayer; readonly text: string };
type SpokenTextListener = Parameters<LiveVoicePlayer["onSpokenText"]>[0];

/**
 * Plays synthesized sentences back to back. Each player opens its stream when queued, so the next
 * sentence buffers while the current one plays. The Live audio source owns the session.
 */
export function createLivePlayer(): LiveVoicePlayer {
  const queue: QueuedSpeech[] = [];
  const listeners = new Set<SpokenTextListener>();
  let current: QueuedSpeech | null = null;

  const release = (item: QueuedSpeech) => {
    // Pause now: release waits behind any pending session change.
    try {
      pauseAudioPlayer(item.player);
    } catch {}
    disposeAudioPlayer(item.player);
  };

  const emit = (text: string, phase: "start" | "end") => {
    for (const listener of listeners) listener({ text, phase });
  };

  const advance = () => {
    if (current) {
      release(current);
      emit(current.text, "end");
    }
    current = queue.shift() ?? null;
    if (!current) return;
    emit(current.text, "start");
    current.player.play();
  };

  return {
    enqueue({ url, text, rate }: LiveVoiceClip): void {
      const player = createAudioPlayer(url, { updateInterval: 250 });
      if (rate !== 1) player.setPlaybackRate(rate);
      const item: QueuedSpeech = { player, text };
      player.addListener("playbackStatusUpdate", (status) => {
        if (current === item && (status.didJustFinish || status.error)) advance();
      });
      queue.push(item);
      if (!current) advance();
    },
    stop() {
      const items = current ? [current, ...queue] : [...queue];
      current = null;
      queue.length = 0;
      for (const item of items) release(item);
    },
    onSpokenText(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

// WebRTC owns the route and session. Keep one player until the call closes: releasing
// the last Expo session keeper between cues can deactivate the shared iOS session.
export function createThinkingCuePlayer() {
  let player: AudioPlayer | undefined;
  let request = 0;
  return {
    async playThinkingCue(wav: Uint8Array<ArrayBuffer>) {
      const current = ++request;
      try {
        if (!player) {
          player = createAudioPlayer(`data:audio/wav;base64,${Base64.encode(wav)}`, {
            keepAudioSessionActive: true,
            allowsExternalPlayback: false,
          });
        } else {
          await player.seekTo(0);
          if (current !== request) return;
        }
        player.play();
      } catch {
        // A failed cue must never interrupt the call.
      }
    },
    stopThinkingCue() {
      request++;
      try {
        player?.pause(false);
      } catch {}
    },
    release() {
      request++;
      try {
        player?.release();
      } catch {}
      player = undefined;
    },
  };
}
