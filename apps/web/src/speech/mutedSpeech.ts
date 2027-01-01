/** How often the muted microphone is measured. */
export const MUTED_SPEECH_INTERVAL_MS = 50;

const MIN_LEVEL = 0.015;
const NOISE_RATIO = 3;
const SPEECH_MS = 250;
// Echo cancellation needs time to settle after the speaker stops.
const ECHO_TAIL_MS = 400;
const COOLDOWN_MS = 8_000;

/**
 * Decides from microphone loudness alone when a muted user starts to speak. Each call takes the
 * RMS of the newest samples and returns true once per utterance, at most once per cooldown.
 * Loud sound while the speaker plays is ignored, because it can be echo.
 */
export function createMutedSpeechDetector() {
  let noise = MIN_LEVEL / NOISE_RATIO;
  let score = 0;
  let speaking = false;
  let echoUntil = -Infinity;
  let quietUntil = -Infinity;
  return (rms: number, now: number, speakerPlaying: boolean): boolean => {
    if (speakerPlaying) echoUntil = now + ECHO_TAIL_MS;
    if (now < echoUntil) {
      score = 0;
      speaking = false;
      return false;
    }
    const loud = rms >= Math.max(MIN_LEVEL, noise * NOISE_RATIO);
    // Follows a fall in room noise quickly and a rise slowly, so speech does not raise the floor.
    noise += (rms - noise) * (rms < noise ? 0.2 : 0.005);
    // Speech dips between syllables, so a quiet sample lowers the score instead of clearing it.
    score = Math.max(0, Math.min(SPEECH_MS, score + (loud ? 1 : -0.5) * MUTED_SPEECH_INTERVAL_MS));
    if (score === 0) speaking = false;
    if (speaking || score < SPEECH_MS) return false;
    speaking = true;
    if (now < quietUntil) return false;
    quietUntil = now + COOLDOWN_MS;
    return true;
  };
}

const SPEAKER_LEVEL = 0.002;

/**
 * Listens for speech on a local copy of a muted microphone until the returned function is called.
 * The copy only feeds an analyser: nothing is sent or stored, and `track` stays disabled.
 */
export function watchMutedSpeech(input: {
  readonly track: MediaStreamTrack;
  /** The remote audio that the speaker plays now, or null while it is silent. */
  readonly speaker: () => MediaStream | null;
  readonly cuePlaying: () => boolean;
  readonly onSpeech: () => void;
}): () => void {
  const context = new AudioContext();
  const local = input.track.clone();
  local.enabled = true;
  const samples = new Float32Array(2048);
  const meter = (stream: MediaStream) => {
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = samples.length;
    source.connect(analyser);
    return () => {
      analyser.getFloatTimeDomainData(samples);
      let energy = 0;
      for (const sample of samples) energy += sample * sample;
      return Math.sqrt(energy / samples.length);
    };
  };
  const release = () => {
    local.stop();
    void context.close();
  };
  let microphone: () => number;
  try {
    microphone = meter(new MediaStream([local]));
  } catch (error) {
    // Firefox refuses a microphone whose sample rate differs from the context's.
    release();
    throw error;
  }
  let remote: { stream: MediaStream; level: () => number } | undefined;
  const detect = createMutedSpeechDetector();
  void context.resume().catch(() => {});
  const timer = setInterval(() => {
    const stream = input.speaker();
    if (stream && remote?.stream !== stream) remote = { stream, level: meter(stream) };
    const playing = input.cuePlaying() || (!!stream && !!remote && remote.level() > SPEAKER_LEVEL);
    if (detect(microphone(), performance.now(), playing)) input.onSpeech();
  }, MUTED_SPEECH_INTERVAL_MS);
  return () => {
    clearInterval(timer);
    release();
  };
}
