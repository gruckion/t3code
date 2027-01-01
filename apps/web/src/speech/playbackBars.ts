const INTERVAL_MS = 33;
const ATTACK_MS = 30;
const RELEASE_MS = 120;
/** RMS where strokes start to leave their resting shape, and where they follow the voice fully. */
const QUIET = 0.003;
const FULL = 0.03;
// The voice's range, split into one band per stroke. The lowest and loudest bands sit in the center.
const BAND_EDGES_HZ = [90, 250, 450, 800, 1_400, 2_400, 4_500];
const BAND_OF_STROKE = [5, 3, 1, 0, 2, 4];
const MIN_SCALE = 0.3;
const MAX_SCALE = 1.9;
/** The icon's view box less its round stroke ends. */
const MAX_HEIGHT = 21;

/**
 * Scales each stroke of the audio lines icon with its own band of the sound in `playback`, until
 * the returned function is called. Silence, or no playback, leaves the icon's own shape. It writes
 * styles directly, and only when a stroke moves.
 */
export function followPlayback(icon: SVGElement, playback: () => MediaStream | null): () => void {
  const strokes = Array.from(icon.querySelectorAll("path"), (path, index) => {
    const height = path.getBBox().height;
    return {
      path,
      band: BAND_OF_STROKE[index % BAND_OF_STROKE.length]!,
      max: Math.min(MAX_SCALE, MAX_HEIGHT / height),
      scale: 1,
      drawn: 1,
    };
  });
  let meter:
    | {
        context: AudioContext;
        analyser: AnalyserNode;
        source: MediaStreamAudioSourceNode;
        stream: MediaStream;
      }
    | undefined;
  const samples = new Float32Array(1024);
  const spectrum = new Uint8Array(samples.length / 2);
  const release = () => {
    meter?.source.disconnect();
    void meter?.context.close();
    meter = undefined;
  };
  const analyse = (stream: MediaStream) => {
    if (meter?.stream === stream) return meter;
    release();
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = samples.length;
    analyser.minDecibels = -85;
    analyser.maxDecibels = -30;
    analyser.smoothingTimeConstant = 0;
    const source = context.createMediaStreamSource(stream);
    source.connect(analyser);
    void context.resume().catch(() => {});
    return (meter = { context, analyser, source, stream });
  };
  const draw = (target: (stroke: (typeof strokes)[number]) => number) => {
    for (const stroke of strokes) {
      const goal = target(stroke);
      const constant = Math.abs(goal - 1) > Math.abs(stroke.scale - 1) ? ATTACK_MS : RELEASE_MS;
      stroke.scale = goal + (stroke.scale - goal) * Math.exp(-INTERVAL_MS / constant);
      if (goal === 1 && Math.abs(stroke.scale - 1) < 0.01) stroke.scale = 1;
      if (stroke.scale === stroke.drawn) continue;
      // A move this small is not visible at the icon's size.
      if (stroke.scale !== 1 && Math.abs(stroke.scale - stroke.drawn) < 0.01) continue;
      stroke.drawn = stroke.scale;
      stroke.path.style.transform = stroke.scale === 1 ? "" : `scaleY(${stroke.scale.toFixed(3)})`;
    }
  };
  const tick = () => {
    if (icon.ownerDocument.visibilityState === "hidden") return;
    const stream = playback();
    if (!stream) {
      release();
      return draw(() => 1);
    }
    const { context, analyser } = analyse(stream);
    analyser.getFloatTimeDomainData(samples);
    let energy = 0;
    for (const sample of samples) energy += sample * sample;
    const rms = Math.sqrt(energy / samples.length);
    const activity = Math.min(1, Math.max(0, (rms - QUIET) / (FULL - QUIET)));
    if (activity === 0) return draw(() => 1);
    analyser.getByteFrequencyData(spectrum);
    const hzPerBin = context.sampleRate / analyser.fftSize;
    draw(({ band, max }) => {
      const from = Math.round(BAND_EDGES_HZ[band]! / hzPerBin);
      const to = Math.max(from + 1, Math.round(BAND_EDGES_HZ[band + 1]! / hzPerBin));
      let peak = 0;
      for (let bin = from; bin < to; bin++) peak = Math.max(peak, spectrum[bin]!);
      // Speech loses energy as frequency rises, so higher bands get a small lift.
      const level = peak === 0 ? 0 : Math.min(1, peak / 255 + band * 0.05);
      return 1 + activity * (MIN_SCALE + (max - MIN_SCALE) * level - 1);
    });
  };
  const timer = setInterval(tick, INTERVAL_MS);
  return () => {
    clearInterval(timer);
    release();
    for (const { path } of strokes) path.style.transform = "";
  };
}
