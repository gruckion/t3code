import { createAudioPlayer, type AudioPlayer } from "expo-audio";
import { disposeAudioPlayer, pauseAudioPlayer } from "../../lib/audioSession";

type QueuedSpeech = { readonly player: AudioPlayer; readonly text: string };

/**
 * Plays synthesized sentences back to back. Each player opens its stream when queued, so the next
 * sentence buffers while the current one plays. The Live audio source owns the session.
 */
export function createLivePlayer() {
  const queue: QueuedSpeech[] = [];
  const listeners = new Set<(text: string) => void>();
  let current: QueuedSpeech | null = null;

  const release = (item: QueuedSpeech) => {
    // Pause now: release waits behind any pending session change.
    try {
      pauseAudioPlayer(item.player);
    } catch {}
    disposeAudioPlayer(item.player);
  };

  const advance = () => {
    if (current) release(current);
    current = queue.shift() ?? null;
    current?.player.play();
  };

  return {
    enqueue(url: string, text: string): void {
      const player = createAudioPlayer(url, { updateInterval: 250 });
      const item: QueuedSpeech = { player, text };
      player.addListener("playbackStatusUpdate", (status) => {
        if (current !== item) return;
        if (status.didJustFinish) {
          for (const listener of listeners) listener(item.text);
          advance();
        } else if (status.error) advance();
      });
      queue.push(item);
      if (!current) advance();
    },
    stop(): void {
      const items = current ? [current, ...queue] : [...queue];
      current = null;
      queue.length = 0;
      for (const item of items) release(item);
    },
    /** Called with each sentence once it has been spoken in full. */
    onSpokenText(listener: (text: string) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
