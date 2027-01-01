// WebRTC updates its playback level every 110 ms.
const PLAYBACK_LEVEL_INTERVAL_MS = 100;
const SILENT_INTERVAL_MS = 250;
/** Comfort noise and codec hiss count as silence. */
const MIN_PEAK = 0.01;
const LOUD_PEAK = 0.4;

/**
 * How loud the remote voice plays now, in [0, 1], from a WebRTC receiver report. WebRTC measures
 * it as it plays, after output is silenced, so the microphone and local sounds are not in it.
 */
export function readPlaybackLevel(report: ReadonlyMap<string, unknown>): number {
  for (const row of report.values()) {
    if (
      typeof row === "object" &&
      row !== null &&
      "type" in row &&
      row.type === "inbound-rtp" &&
      "audioLevel" in row &&
      typeof row.audioLevel === "number"
    )
      return row.audioLevel < MIN_PEAK ? 0 : Math.min(1, row.audioLevel / LOUD_PEAK);
  }
  return 0;
}

/** Reports each change of the playback level until the returned function is called. */
export function watchPlaybackLevel(
  measure: () => Promise<number>,
  onLevel: (level: number) => void,
): () => void {
  let stopped = false;
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function sample() {
    // The animation is optional. A failed report must not affect the call.
    const level = await measure().catch(() => 0);
    if (stopped) return;
    if (level !== last) onLevel(level);
    last = level;
    timer = setTimeout(sample, level > 0 ? PLAYBACK_LEVEL_INTERVAL_MS : SILENT_INTERVAL_MS);
  }
  void sample();

  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
