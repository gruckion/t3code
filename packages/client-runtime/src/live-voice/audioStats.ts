// oxlint-disable effecttsgo/global-timers -- The poller runs in web and React Native clients, outside an Effect runtime.
type AudioReport = {
  type?: "inbound-rtp" | "media-playout";
  synthesizedSamplesDuration?: number;
  synthesizedSamplesEvents?: number;
  id: string;
  timestamp: number;
  jitter?: number;
  packetsReceived?: number;
  packetsLost?: number;
  packetsDiscarded?: number;
  concealedSamples?: number;
  concealmentEvents?: number;
  totalSamplesReceived?: number;
  jitterBufferDelay?: number;
  jitterBufferEmittedCount?: number;
  insertedSamplesForDeceleration?: number;
  removedSamplesForAcceleration?: number;
};

export function createVoiceAudioStats() {
  // Receiver and playout reports interleave. Keep only recently sampled IDs as tracks change.
  const previous = new Map<string, AudioReport>();
  return (current: AudioReport) => {
    const last = previous.get(current.id);
    previous.delete(current.id);
    previous.set(current.id, current);
    if (previous.size > 16) previous.delete(previous.keys().next().value!);
    const stats: Record<string, number> = {};
    if (current.jitter !== undefined) stats.jitterMs = Math.round(current.jitter * 1000);
    if (!last || last.type !== current.type || current.timestamp <= last.timestamp) return stats;
    stats.intervalMs = Math.round(current.timestamp - last.timestamp);
    if (current.type === "media-playout") {
      if (
        current.synthesizedSamplesDuration !== undefined &&
        last.synthesizedSamplesDuration !== undefined &&
        current.synthesizedSamplesDuration >= last.synthesizedSamplesDuration
      ) {
        stats.synthesizedSamplesMs = Math.round(
          (current.synthesizedSamplesDuration - last.synthesizedSamplesDuration) * 1000,
        );
      }
      if (
        current.synthesizedSamplesEvents !== undefined &&
        last.synthesizedSamplesEvents !== undefined &&
        current.synthesizedSamplesEvents >= last.synthesizedSamplesEvents
      ) {
        stats.synthesizedSamplesEvents =
          current.synthesizedSamplesEvents - last.synthesizedSamplesEvents;
      }
      return stats;
    }
    for (const key of [
      "packetsReceived",
      "packetsLost",
      "packetsDiscarded",
      "concealedSamples",
      "concealmentEvents",
      "totalSamplesReceived",
      "insertedSamplesForDeceleration",
      "removedSamplesForAcceleration",
    ] as const) {
      const before = last[key],
        after = current[key];
      if (before !== undefined && after !== undefined) stats[key] = after - before;
    }
    if (
      current.jitterBufferDelay !== undefined &&
      last.jitterBufferDelay !== undefined &&
      current.jitterBufferEmittedCount !== undefined &&
      last.jitterBufferEmittedCount !== undefined
    ) {
      const emitted = current.jitterBufferEmittedCount - last.jitterBufferEmittedCount;
      if (emitted > 0)
        stats.bufferMs = Math.round(
          (1000 * (current.jitterBufferDelay - last.jitterBufferDelay)) / emitted,
        );
    }
    return stats;
  };
}

const COUNTERS = [
  "synthesizedSamplesDuration",
  "synthesizedSamplesEvents",
  "jitter",
  "packetsReceived",
  "packetsLost",
  "packetsDiscarded",
  "concealedSamples",
  "concealmentEvents",
  "totalSamplesReceived",
  "jitterBufferDelay",
  "jitterBufferEmittedCount",
  "insertedSamplesForDeceleration",
  "removedSamplesForAcceleration",
] as const satisfies readonly (keyof AudioReport)[];

function isIncomingAudio(row: unknown): row is AudioReport {
  if (typeof row !== "object" || row === null) return false;
  const values: Partial<Record<string, unknown>> = { ...row };
  return (
    (values.type === "media-playout" ||
      (values.type === "inbound-rtp" && values.kind === "audio")) &&
    typeof values.id === "string" &&
    typeof values.timestamp === "number" &&
    COUNTERS.every((key) => values[key] === undefined || typeof values[key] === "number")
  );
}

/** Reports counters for the incoming voice, never its sound, until the returned function runs. */
export function watchVoiceAudio(
  measure: () => Promise<ReadonlyMap<string, unknown>>,
  report: (metrics: Record<string, number>) => void,
  intervalMs = 5000,
): () => void {
  const sample = createVoiceAudioStats();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function poll() {
    try {
      const rows = await measure();
      if (stopped) return;
      for (const row of rows.values()) {
        if (!isIncomingAudio(row)) continue;
        const metrics = sample(row);
        if (metrics.intervalMs !== undefined) report(metrics);
      }
    } catch {
      if (!stopped) report({ statsError: 1 });
    }
    if (!stopped) timer = setTimeout(poll, intervalMs);
  }
  void poll();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
