import { expect, it, vi } from "vite-plus/test";
import { createLivePlayer } from "./livePlayer";

type StatusListener = (status: { didJustFinish?: boolean; error?: string }) => void;

const players = vi.hoisted(() => {
  const created: {
    play: () => void;
    pause: () => void;
    finish: () => void;
  }[] = [];
  return created;
});

vi.mock("expo-audio", () => ({
  AudioModule: { setAudioSessionOwner: vi.fn() },
  setAudioModeAsync: vi.fn(async () => {}),
  setIsAudioActiveAsync: vi.fn(async () => {}),
  createAudioPlayer: vi.fn(() => {
    const listeners: StatusListener[] = [];
    const player = {
      play: vi.fn(),
      pause: vi.fn(),
      release: vi.fn(),
      addListener: (_event: string, listener: StatusListener) => {
        listeners.push(listener);
        return { remove() {} };
      },
      finish: () => {
        for (const listener of listeners) listener({ didJustFinish: true });
      },
    };
    players.push(player);
    return player;
  }),
}));

it("speaks sentences in order and stops the rest at once on barge-in", () => {
  const live = createLivePlayer();
  const spoken: string[] = [];
  live.onSpokenText((text) => spoken.push(text));

  live.enqueue("https://speech/1", "First.");
  live.enqueue("https://speech/2", "Second.");
  live.enqueue("https://speech/3", "Third.");
  const [first, second, third] = players;
  expect(first!.play).toHaveBeenCalledOnce();
  expect(second!.play).not.toHaveBeenCalled();

  first!.finish();
  expect(spoken).toEqual(["First."]);
  expect(second!.play).toHaveBeenCalledOnce();

  live.stop();
  expect(second!.pause).toHaveBeenCalled();
  expect(third!.play).not.toHaveBeenCalled();
  second!.finish();
  expect(spoken).toEqual(["First."]);
});
