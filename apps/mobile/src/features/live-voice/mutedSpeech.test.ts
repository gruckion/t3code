import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { readMicrophoneEnergy, watchMutedSpeech } from "./mutedSpeech";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function microphone() {
  const onSpeech = vi.fn();
  const total = { energy: 0, duration: 0 };
  let level = 0;
  let ignored = false;
  const stop = watchMutedSpeech({
    async measure() {
      total.energy += level * level * 0.2;
      total.duration += 0.2;
      return readMicrophoneEnergy(
        new Map([
          [
            "mic",
            {
              type: "media-source",
              totalAudioEnergy: total.energy,
              totalSamplesDuration: total.duration,
            },
          ],
        ]),
      );
    },
    ignore: () => ignored,
    onSpeech,
  });
  return {
    onSpeech,
    stop,
    async hear(ms: number, next: number, speaker = false) {
      level = next;
      ignored = speaker;
      await vi.advanceTimersByTimeAsync(ms);
    },
  };
}

it("hints once for each utterance, at most once per cooldown, and never after unmute", async () => {
  const mic = microphone();
  await mic.hear(2_000, 0.003);
  await mic.hear(600, 0.5);
  await mic.hear(2_000, 0.003);
  expect(mic.onSpeech).toHaveBeenCalledTimes(0);
  await mic.hear(2_000, 0.2);
  expect(mic.onSpeech).toHaveBeenCalledTimes(1);
  await mic.hear(1_000, 0.003);
  await mic.hear(1_000, 0.2);
  expect(mic.onSpeech).toHaveBeenCalledTimes(1);
  await mic.hear(9_000, 0.003);
  await mic.hear(1_000, 0.2);
  expect(mic.onSpeech).toHaveBeenCalledTimes(2);
  await mic.hear(9_000, 0.003);
  mic.stop();
  await mic.hear(3_000, 0.2);
  expect(mic.onSpeech).toHaveBeenCalledTimes(2);
});

it("ignores echo while the speaker plays and just after", async () => {
  const mic = microphone();
  await mic.hear(3_000, 0.2, true);
  await mic.hear(400, 0.2);
  await mic.hear(1_000, 0.003);
  expect(mic.onSpeech).not.toHaveBeenCalled();
  await mic.hear(1_000, 0.2);
  expect(mic.onSpeech).toHaveBeenCalledTimes(1);
});
