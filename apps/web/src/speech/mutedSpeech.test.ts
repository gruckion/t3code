import { expect, it } from "vite-plus/test";
import { createMutedSpeechDetector, MUTED_SPEECH_INTERVAL_MS } from "./mutedSpeech";

function microphone() {
  const detect = createMutedSpeechDetector();
  let now = 0;
  /** Counts nudges while `levels` repeat for `ms`. */
  return (ms: number, levels: readonly number[], speakerPlaying = false) => {
    let nudges = 0;
    for (let i = 0; i < ms / MUTED_SPEECH_INTERVAL_MS; i++) {
      now += MUTED_SPEECH_INTERVAL_MS;
      if (detect(levels[i % levels.length]!, now, speakerPlaying)) nudges++;
    }
    return nudges;
  };
}
const SPEECH = [0.08, 0.1, 0.06, 0.005];

it("nudges once for an utterance and again only after the cooldown", () => {
  const hear = microphone();
  expect(hear(2_000, [0.003])).toBe(0);
  expect(hear(3_000, SPEECH)).toBe(1);
  hear(1_000, [0.003]);
  expect(hear(1_000, SPEECH)).toBe(0);
  hear(8_000, [0.003]);
  expect(hear(1_000, SPEECH)).toBe(1);
});

it("ignores clicks and steady room noise", () => {
  const hear = microphone();
  expect(hear(100, [0.5])).toBe(0);
  expect(hear(10_000, [0.01])).toBe(0);
});

it("ignores echo while the speaker plays and just after", () => {
  const hear = microphone();
  expect(hear(3_000, SPEECH, true)).toBe(0);
  expect(hear(300, SPEECH)).toBe(0);
  hear(1_000, [0.003]);
  expect(hear(1_000, SPEECH)).toBe(1);
});
