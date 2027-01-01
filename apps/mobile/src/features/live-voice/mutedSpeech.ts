const INTERVAL_MS = 200;
// WebRTC adds up peaks, which are several times higher than the average level of speech.
const MIN_LEVEL = 0.05;
const NOISE_RATIO = 3;
// WebRTC holds a peak for 110 ms and then lets it decay, so one tap can fill three samples.
const SPEECH_SAMPLES = 4;
// Echo cancellation needs time to settle after the speaker stops.
const ECHO_TAIL_MS = 600;
const COOLDOWN_MS = 8_000;

type Energy = { readonly energy: number; readonly duration: number };

/** Loudness totals of the local microphone in a WebRTC sender report. */
export function readMicrophoneEnergy(report: ReadonlyMap<string, unknown>): Energy | undefined {
  for (const row of report.values()) {
    if (
      typeof row === "object" &&
      row !== null &&
      "type" in row &&
      row.type === "media-source" &&
      "totalAudioEnergy" in row &&
      typeof row.totalAudioEnergy === "number" &&
      "totalSamplesDuration" in row &&
      typeof row.totalSamplesDuration === "number"
    )
      return { energy: row.totalAudioEnergy, duration: row.totalSamplesDuration };
  }
}

/**
 * Watches the loudness of a muted microphone until the returned function is called. WebRTC
 * measures it on the device before it replaces muted audio with silence, so the track stays
 * disabled and this never reads, sends or stores audio.
 */
export function watchMutedSpeech(input: {
  readonly measure: () => Promise<Energy | undefined>;
  /** True when sound from the speaker can reach the microphone, or when nobody sees the hint. */
  readonly ignore: () => boolean;
  readonly onSpeech: () => void;
}): () => void {
  let stopped = false;
  let last: Energy | undefined;
  let noise = MIN_LEVEL / NOISE_RATIO;
  let score = 0;
  let speaking = false;
  let ignoreUntil = 0;
  let quietUntil = 0;
  let timer = setTimeout(sample, INTERVAL_MS);

  async function sample() {
    try {
      const current = await input.measure();
      if (stopped) return;
      if (current) hear(current);
    } catch {
      // The hint is optional. A failed report must not affect the call.
    }
    if (!stopped) timer = setTimeout(sample, INTERVAL_MS);
  }

  function hear(current: Energy) {
    const previous = last;
    last = current;
    const now = Date.now();
    if (input.ignore()) ignoreUntil = now + ECHO_TAIL_MS;
    if (now < ignoreUntil) {
      score = 0;
      speaking = false;
      return;
    }
    if (!previous || current.duration <= previous.duration) return;
    const level = Math.sqrt(
      Math.max(0, current.energy - previous.energy) / (current.duration - previous.duration),
    );
    const loud = level >= Math.max(MIN_LEVEL, noise * NOISE_RATIO);
    // Follows a fall in room noise quickly and a rise slowly, so speech does not raise the floor.
    noise += (level - noise) * (level < noise ? 0.6 : 0.02);
    score = Math.max(0, Math.min(SPEECH_SAMPLES, score + (loud ? 1 : -0.5)));
    if (score === 0) speaking = false;
    if (speaking || score < SPEECH_SAMPLES) return;
    speaking = true;
    if (now < quietUntil) return;
    quietUntil = now + COOLDOWN_MS;
    input.onSpeech();
  }

  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
