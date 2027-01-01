import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { readPlaybackLevel, watchPlaybackLevel } from "./playbackLevel";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("follows only the remote voice, rests in silence and stops with the call", async () => {
  let remote = 0;
  const levels: number[] = [];
  const stop = watchPlaybackLevel(
    async () =>
      readPlaybackLevel(
        new Map([
          ["mic", { type: "media-source", audioLevel: 0.9 }],
          ["voice", { type: "inbound-rtp", audioLevel: remote }],
        ]),
      ),
    (level) => levels.push(level),
  );
  const play = async (level: number) => {
    remote = level;
    await vi.advanceTimersByTimeAsync(1_000);
  };
  await play(0);
  await play(0.005);
  expect(levels).toEqual([]);
  await play(0.2);
  await play(0.8);
  await play(0);
  expect(levels).toEqual([0.5, 1, 0]);
  stop();
  await play(0.2);
  expect(levels).toEqual([0.5, 1, 0]);
  expect(vi.getTimerCount()).toBe(0);
});
