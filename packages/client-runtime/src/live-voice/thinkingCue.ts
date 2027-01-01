import { encodeSpeechWav } from "@t3tools/shared/speech";

let wav: Uint8Array<ArrayBuffer> | undefined;

/** A soft double tap with a quieter echo. Bake in the level and gap so both players sound alike. */
export function thinkingCueWav() {
  if (wav) return wav;
  const rate = 16_000;
  const samples = new Float32Array(rate * 0.56);
  for (let i = 0; i < rate * 0.22; i++) {
    const t = i / rate;
    const phase = 2 * Math.PI * 330 * t;
    const envelope = (1 - Math.exp(-100 * t)) * Math.exp(-25 * t);
    const tone = 0.032 * envelope * (Math.sin(phase) + 0.12 * Math.sin(2 * phase));
    samples[i] = tone;
    samples[i + rate * 0.34] = tone * 0.7;
  }
  wav = encodeSpeechWav(samples);
  return wav;
}

/** A pair of soft, overlapping pings while the callback greeting starts. */
export function pickupCueWav() {
  const rate = 16_000;
  const samples = new Float32Array(rate * 0.38);
  for (let i = 0; i < rate * 0.24; i++) {
    const t = i / rate;
    const envelope = 0.22 * (1 - Math.exp(-240 * t)) * Math.exp(-14 * t) * (1 - t / 0.24);
    samples[i] = (samples[i] ?? 0) + envelope * Math.sin(2 * Math.PI * 620 * t);
    samples[i + rate * 0.14] = envelope * Math.sin(2 * Math.PI * 830 * t);
  }
  return encodeSpeechWav(samples);
}

/** A short upward chirp, distinct from the low, repeated thinking cue. */
export const readyCueWav = () => chirpWav(560, 944);

/** The ready chirp played downward, as a call that connected hangs up. */
export const hangUpCueWav = () => chirpWav(944, 560);

function chirpWav(from: number, to: number) {
  const rate = 16_000;
  const duration = 0.24;
  const samples = new Float32Array(rate * duration);
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const envelope = (1 - Math.exp(-160 * t)) * Math.exp(-18 * t) * (1 - t / duration);
    const phase = 2 * Math.PI * (from * t + ((to - from) / (2 * duration)) * t * t);
    samples[i] = 0.18 * envelope * Math.sin(phase);
  }
  return encodeSpeechWav(samples);
}
