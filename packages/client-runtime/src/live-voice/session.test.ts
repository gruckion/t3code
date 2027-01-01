import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { createVoiceAudioStats, watchVoiceAudio } from "./audioStats.ts";
import { createVoiceTranscript, voiceMessages } from "./transcript.ts";

import {
  createLiveVoiceSession,
  LIVE_VOICE_END_OF_TURN_MS,
  liveVoiceSpacedText,
  liveVoiceSpeakableEnd,
  type LiveVoiceClip,
  type LiveVoiceStreamHandlers,
} from "./session.ts";

function harness() {
  const streams: Array<{
    handlers: LiveVoiceStreamHandlers;
    fed: number;
    finish: ReturnType<typeof Promise.withResolvers<string>>;
    cancelled: boolean;
  }> = [];
  let spoken: ((event: { text: string; phase: "start" | "end" }) => void) | null = null;
  let onPcm: ((chunk: Float32Array) => void) | null = null;
  const enqueued: LiveVoiceClip[] = [];
  const sent: string[] = [];
  const audioSource = {
    start: vi.fn(async (listener: (chunk: Float32Array) => void) => {
      onPcm = listener;
    }),
    stop: vi.fn(),
  };
  const player = {
    enqueue: vi.fn((clip: LiveVoiceClip) => void enqueued.push(clip)),
    stop: vi.fn(),
    onSpokenText: (listener: (event: { text: string; phase: "start" | "end" }) => void) => {
      spoken = listener;
      return () => {
        spoken = null;
      };
    },
  };
  const session = createLiveVoiceSession({
    audioSource,
    player,
    prepareModel: async () => "live-model",
    openStream: async (handlers) => {
      const entry = {
        handlers,
        fed: 0,
        finish: Promise.withResolvers<string>(),
        cancelled: false,
      };
      streams.push(entry);
      return {
        feed: (pcm) => {
          entry.fed += pcm.length;
        },
        finish: () => entry.finish.promise,
        cancel: () => {
          entry.cancelled = true;
        },
      };
    },
    synthesize: async (markdown) => ({ url: `audio:${markdown}`, text: markdown, rate: 1 }),
    send: async (text) => void sent.push(text),
  });
  const say = async (text: string) => {
    const stream = streams.at(-1)!;
    stream.handlers.onVoiceActivity("speech-start");
    stream.handlers.onText({ committed: text, tentative: "" });
    stream.handlers.onVoiceActivity("speech-end");
    await vi.advanceTimersByTimeAsync(LIVE_VOICE_END_OF_TURN_MS);
    stream.finish.resolve(text);
    await vi.advanceTimersByTimeAsync(0);
  };
  return {
    session,
    streams,
    enqueued,
    sent,
    audioSource,
    player,
    say,
    pcm: (samples: number) => onPcm?.(new Float32Array(samples)),
    spoken: (text: string, phase: "start" | "end") => spoken?.({ text, phase }),
  };
}

describe("createLiveVoiceSession", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("sends what the user said after a pause, then reads the reply and listens again", async () => {
    const live = harness();
    await live.session.start({
      running: false,
      replies: [{ id: "old", markdown: "Old.", streaming: false }],
    });
    expect(live.session.getSnapshot().state).toBe("listening");
    live.pcm(1600);
    expect(live.streams[0]!.fed).toBe(1600);
    expect(live.streams[0]!.handlers.speechModelId).toBe("live-model");

    await live.say("What changed?");
    expect(live.sent).toEqual(["What changed?"]);
    expect(live.streams).toHaveLength(2);
    live.session.updateThread({
      running: true,
      replies: [{ id: "old", markdown: "Old.", streaming: false }],
    });
    expect(live.session.getSnapshot().state).toBe("working");

    live.session.updateThread({
      running: true,
      replies: [
        { id: "old", markdown: "Old.", streaming: false },
        { id: "new", markdown: "Two files changed. The tests", streaming: true },
      ],
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(live.enqueued.map((clip) => clip.text)).toEqual(["Two files changed."]);
    expect(live.session.getSnapshot().state).toBe("speaking");

    live.session.updateThread({
      running: false,
      replies: [
        { id: "old", markdown: "Old.", streaming: false },
        { id: "new", markdown: "Two files changed. The tests pass.", streaming: false },
      ],
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(live.enqueued.map((clip) => clip.text)).toEqual([
      "Two files changed.",
      " The tests pass.",
    ]);
    live.spoken("Two files changed.", "start");
    live.spoken("Two files changed.", "end");
    live.spoken(" The tests pass.", "start");
    live.spoken(" The tests pass.", "end");
    expect(live.session.getSnapshot().state).toBe("listening");
  });

  it("stops a reply the user talks over and tells the agent what they heard", async () => {
    const live = harness();
    await live.session.start({ running: false, replies: [] });
    await live.say("Explain it.");
    live.session.updateThread({
      running: true,
      replies: [{ id: "r", markdown: "First point. Second point. Third", streaming: true }],
    });
    await vi.advanceTimersByTimeAsync(0);
    live.spoken("First point. Second point.", "start");

    live.streams.at(-1)!.handlers.onVoiceActivity("speech-start");
    expect(live.player.stop).toHaveBeenCalled();
    expect(live.session.getSnapshot().state).toBe("interrupted");
    expect(live.session.getSnapshot().interrupted.get("r")).toBe(
      "First point. Second point.".length,
    );

    // The rest of the interrupted reply is not read.
    live.session.updateThread({
      running: true,
      replies: [{ id: "r", markdown: "First point. Second point. Third point.", streaming: false }],
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(live.enqueued).toHaveLength(1);

    const stream = live.streams.at(-1)!;
    stream.handlers.onText({ committed: "Stop, do the other thing.", tentative: "" });
    stream.handlers.onVoiceActivity("speech-end");
    await vi.advanceTimersByTimeAsync(LIVE_VOICE_END_OF_TURN_MS);
    stream.finish.resolve("Stop, do the other thing.");
    await vi.advanceTimersByTimeAsync(0);
    expect(live.sent.at(-1)).toBe(
      '[You were interrupted after: "Second point."]\n\nStop, do the other thing.',
    );
    expect(live.session.getSnapshot().state).toBe("working");
  });

  it("does not end the turn while the user keeps talking", async () => {
    const live = harness();
    await live.session.start({ running: false, replies: [] });
    const stream = live.streams[0]!;
    stream.handlers.onVoiceActivity("speech-start");
    stream.handlers.onVoiceActivity("speech-end");
    await vi.advanceTimersByTimeAsync(LIVE_VOICE_END_OF_TURN_MS - 100);
    stream.handlers.onVoiceActivity("speech-start");
    await vi.advanceTimersByTimeAsync(LIVE_VOICE_END_OF_TURN_MS);
    expect(live.streams).toHaveLength(1);
    expect(live.session.getSnapshot().state).toBe("listening");
  });

  it("releases the microphone and every stream when stopped", async () => {
    const live = harness();
    await live.session.start({ running: false, replies: [] });
    live.session.stop();
    expect(live.audioSource.stop).toHaveBeenCalled();
    expect(live.player.stop).toHaveBeenCalled();
    expect(live.streams[0]!.cancelled).toBe(true);
    expect(live.session.getSnapshot().state).toBe("off");
    live.pcm(1600);
    expect(live.streams[0]!.fed).toBe(0);
  });
});

describe("liveVoiceSpeakableEnd", () => {
  it("cuts after finished sentences, never inside a code fence or after a list number", () => {
    expect(liveVoiceSpeakableEnd("Done. Next", 0, false)).toBe(5);
    expect(liveVoiceSpeakableEnd("1. Item", 0, false)).toBe(0);
    expect(liveVoiceSpeakableEnd("Run:\n```\na. b\n", 0, false)).toBe(0);
    expect(liveVoiceSpeakableEnd("Run:\n```\na. b\n```\nThen", 0, false)).toBe(18);
    expect(liveVoiceSpeakableEnd("Partial", 0, true)).toBe(7);
  });
});

describe("liveVoiceSpacedText", () => {
  it("puts back the space a streaming engine drops between sentences and parts", () => {
    expect(liveVoiceSpacedText({ committed: "I added?and Then.It", tentative: "works" })).toEqual({
      committed: "I added? and Then. It",
      tentative: " works",
    });
    expect(liveVoiceSpacedText({ committed: "Use Next.js 3.5", tentative: "" }).committed).toBe(
      "Use Next.js 3.5",
    );
  });
});

it("streams both speakers once, keeps final corrections, and finishes a cut-off reply locally", () => {
  const thread = "voice-test-thread";
  const transcript = createVoiceTranscript(thread);
  transcript.receive({ type: "input_transcript.added", item: { text: " Hello" } });
  transcript.receive({
    type: "turn.created",
    turn: { id: "first", role: "user", transcript: " Hello" },
  });
  transcript.receive({ type: "turn.delta", turn_id: "first", delta: " there" });
  expect(voiceMessages(thread)[0]?.text).toBe("Hello there");
  transcript.receive({
    type: "turn.done",
    turn: { id: "first", role: "user", transcript: " Hello there!" },
  });
  transcript.receive({ type: "turn.delta", turn_id: "first", delta: " there" });
  transcript.receive({
    type: "turn.created",
    turn: { id: "second", role: "assistant", transcript: " Hi" },
  });
  transcript.receive({ type: "turn.delta", turn_id: "second", delta: " again." });
  expect(transcript.finish()).toMatchObject([
    { role: "assistant", text: "Hi again.", interrupted: true },
  ]);
  expect(transcript.finish()).toEqual([]);
  expect(voiceMessages(thread)).toMatchObject([
    { role: "user", text: "Hello there!", streaming: false },
    { role: "assistant", text: "Hi again.", streaming: false },
  ]);
  expect(voiceMessages("other-thread")).toHaveLength(0);
});

it("restores a companion transcript without sending history back as fresh speech", () => {
  const key = "reconnected-voice";
  const transcript = createVoiceTranscript(key);
  transcript.restore([
    { role: "user", text: "How long?" },
    {
      role: "assistant",
      text: "Ten minutes.",
      id: "voice:original",
      createdAt: "2026-12-01T01:00:00.000Z",
      interrupted: true,
    },
  ]);
  expect(voiceMessages(key)[1]).toMatchObject({
    id: "voice:original",
    createdAt: "2026-12-01T01:00:00.000Z",
    interrupted: true,
  });
  const event = {
    type: "turn.done",
    turn: { id: "new", role: "user", transcript: "Still running?" },
  };
  expect(transcript.receive(event)?.text).toBe("Still running?");
  expect(transcript.receive(event)).toBeUndefined();
  expect(voiceMessages(key).map((m) => m.text)).toEqual([
    "How long?",
    "Ten minutes.",
    "Still running?",
  ]);
  expect(voiceMessages("second-voice")).toHaveLength(0);
});

it("reports interval jitter, buffer delay and concealment without comparing different receivers", () => {
  const sample = createVoiceAudioStats();
  sample({
    id: "a",
    timestamp: 1000,
    packetsLost: 4,
    jitterBufferDelay: 2,
    jitterBufferEmittedCount: 100,
    concealedSamples: 60,
  });
  expect(
    sample({
      id: "a",
      timestamp: 2020,
      packetsLost: 6,
      jitterBufferDelay: 5,
      jitterBufferEmittedCount: 200,
      concealedSamples: 160,
      jitter: 0.015,
    }),
  ).toEqual({
    intervalMs: 1020,
    packetsLost: 2,
    jitterMs: 15,
    bufferMs: 30,
    concealedSamples: 100,
  });
  expect(sample({ id: "b", timestamp: 3000, packetsLost: 0 })).toEqual({});
});

it("tracks interleaved receivers separately and evicts stale baselines", () => {
  const sample = createVoiceAudioStats();
  sample({ id: "a", timestamp: 1000, packetsReceived: 4 });
  sample({ id: "b", timestamp: 1050, packetsReceived: 200 });
  expect(sample({ id: "a", timestamp: 2000, packetsReceived: 8 })).toEqual({
    intervalMs: 1000,
    packetsReceived: 4,
  });
  expect(sample({ id: "b", timestamp: 2030, packetsReceived: 220 })).toEqual({
    intervalMs: 980,
    packetsReceived: 20,
  });
  for (let i = 0; i < 100; i++) sample({ id: "old-" + i, timestamp: 3000 });
  expect(sample({ id: "a", timestamp: 4000, packetsReceived: 120 })).toEqual({});
});

it("polls only incoming audio counters and stops with the call", async () => {
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  let timestamp = 0;
  const measure = vi.fn(async () => {
    timestamp += 5000;
    const row = { id: "in", timestamp, packetsReceived: timestamp / 100, audioLevel: 0.5 };
    return new Map<string, unknown>([
      ["in", { ...row, type: "inbound-rtp", kind: "audio" }],
      ["video", { ...row, id: "video", type: "inbound-rtp", kind: "video" }],
      ["mic", { ...row, id: "mic", type: "media-source", kind: "audio" }],
      ["bad", { ...row, id: "bad", type: "media-playout", jitter: "text" }],
    ]);
  });
  const report = vi.fn();
  const stop = watchVoiceAudio(measure, report);
  await vi.advanceTimersByTimeAsync(5000);
  expect(report).toHaveBeenCalledExactlyOnceWith({ intervalMs: 5000, packetsReceived: 50 });
  measure.mockRejectedValueOnce(new Error("private"));
  await vi.advanceTimersByTimeAsync(5000);
  expect(report).toHaveBeenLastCalledWith({ statsError: 1 });
  stop();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(report).toHaveBeenCalledTimes(2);
});

it("reports synthesized playout per interval without mixing it into RTP stats", () => {
  const sample = createVoiceAudioStats();
  const playout = {
    type: "media-playout" as const,
    id: "speaker",
    timestamp: 1000,
    synthesizedSamplesDuration: 1.03,
    synthesizedSamplesEvents: 3,
  };
  expect(sample(playout)).toEqual({});
  sample({ id: "rtp", timestamp: 1000, packetsReceived: 9 });
  expect(
    sample({
      ...playout,
      timestamp: 2000,
      synthesizedSamplesDuration: 1.055,
      synthesizedSamplesEvents: 5,
    }),
  ).toEqual({
    intervalMs: 1000,
    synthesizedSamplesMs: 25,
    synthesizedSamplesEvents: 2,
  });
  expect(sample({ id: "rtp", timestamp: 2000, packetsReceived: 19 })).toEqual({
    intervalMs: 1000,
    packetsReceived: 10,
  });
});
