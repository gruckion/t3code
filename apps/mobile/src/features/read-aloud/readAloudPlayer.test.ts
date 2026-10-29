import { type AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
import {
  EnvironmentId,
  ReadAloudError,
  type ReadAloudPrepareResult,
  type ReadAloudSynthesizeInput,
  type ReadAloudSynthesizeResult,
} from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  createReadAloudPlayer,
  type ReadAloudAudioEvents,
  type ReadAloudProblem,
} from "./readAloudPlayer";

const environmentId = EnvironmentId.make("environment-test");
type SynthesizeResult = AtomCommandResult<ReadAloudSynthesizeResult, unknown>;

const prepared = (spokenChars: number, cached: boolean, blockCount = 2) =>
  AsyncResult.success<ReadAloudPrepareResult, unknown>({
    blocks: Array.from({ length: blockCount }, (_, index) => ({
      kind: "paragraph" as const,
      sourceStart: index * 10,
      sourceEnd: index * 10 + 9,
    })),
    spokenChars,
    cached,
  });

const chunk = (block: number, chunkIndex: number, chunkCount: number) =>
  AsyncResult.success<ReadAloudSynthesizeResult, unknown>({
    spokenText: "Spoken text.",
    chunkIndex,
    chunkCount,
    chunkStart: 0,
    chunkEnd: 12,
    audioUrl: `/api/assets/b${block}c${chunkIndex}.mp3`,
    durationSeconds: 1,
    words: [],
    segments: [],
  });

/** Each `next*` promise settles at the following call of that dependency. */
function createHarness(options: {
  readonly prepare: AtomCommandResult<ReadAloudPrepareResult, unknown>;
  readonly confirm?: boolean;
}) {
  const requests: Array<{
    readonly input: ReadAloudSynthesizeInput;
    readonly signal: AbortSignal;
    readonly reply: PromiseWithResolvers<SynthesizeResult>;
  }> = [];
  let requested = Promise.withResolvers<void>();
  let loaded = Promise.withResolvers<string>();
  let preloaded = Promise.withResolvers<string>();
  let reported = Promise.withResolvers<ReadAloudProblem>();
  let events: ReadAloudAudioEvents | null = null;
  let playStarts = true;
  const settle = <T>(current: PromiseWithResolvers<T>, value: T) => {
    current.resolve(value);
  };
  const audio = {
    load: vi.fn((url: string, _rate: number, next: ReadAloudAudioEvents) => {
      events = next;
      const current = loaded;
      loaded = Promise.withResolvers();
      settle(current, url);
    }),
    play: vi.fn(async () => playStarts),
    pause: vi.fn(),
    setPlaybackRate: vi.fn(),
    preload: vi.fn((url: string) => {
      const current = preloaded;
      preloaded = Promise.withResolvers();
      settle(current, url);
    }),
    release: vi.fn(),
  };
  let confirmRequested = Promise.withResolvers<void>();
  const confirmCost = vi.fn(async (_spokenChars: number) => {
    const current = confirmRequested;
    confirmRequested = Promise.withResolvers();
    settle(current, undefined);
    return options.confirm ?? true;
  });
  const player = createReadAloudPlayer({
    prepare: async () => options.prepare,
    synthesize: (_environmentId, input, signal) => {
      const reply = Promise.withResolvers<SynthesizeResult>();
      requests.push({ input, signal, reply });
      const current = requested;
      requested = Promise.withResolvers();
      settle(current, undefined);
      return reply.promise;
    },
    resolveAudioUrl: (_environmentId, audioUrl) => `https://phone-reachable.test${audioUrl}`,
    audio,
    confirmCost,
    report: (problem) => {
      const current = reported;
      reported = Promise.withResolvers();
      settle(current, problem);
    },
  });
  return {
    player,
    audio,
    confirmCost,
    requests,
    nextRequest: () => requested.promise,
    nextLoad: () => loaded.promise,
    nextPreload: () => preloaded.promise,
    nextReport: () => reported.promise,
    nextConfirm: () => confirmRequested.promise,
    events: () => {
      if (events === null) throw new Error("No audio loaded");
      return events;
    },
    setPlayStarts: (value: boolean) => {
      playStarts = value;
    },
    start: (regenerate = false) =>
      player.start({
        environmentId,
        threadKey: "thread",
        messageId: "message",
        markdown: "First.\n\nSecond.",
        regenerate,
        playbackRate: 1.25,
      }),
  };
}

describe("createReadAloudPlayer", () => {
  it("plays chunks and blocks in order, generating only the next one while one plays", async () => {
    const harness = createHarness({ prepare: prepared(100, false) });
    const firstRequest = harness.nextRequest();
    harness.start();
    await firstRequest;
    expect(harness.requests.map((request) => request.input)).toEqual([
      { markdown: "First.\n\nSecond.", blockIndex: 0 },
    ]);

    const firstLoad = harness.nextLoad();
    harness.requests[0]!.reply.resolve(chunk(0, 0, 2));
    expect(await firstLoad).toBe("https://phone-reachable.test/api/assets/b0c0.mp3");
    expect(harness.audio.load.mock.calls[0]![1]).toBe(1.25);
    expect(harness.requests.map((request) => request.input.chunkIndex)).toEqual([undefined, 1]);

    const preload = harness.nextPreload();
    harness.requests[1]!.reply.resolve(chunk(0, 1, 2));
    expect(await preload).toBe("https://phone-reachable.test/api/assets/b0c1.mp3");
    expect(harness.requests).toHaveLength(2);

    const secondLoad = harness.nextLoad();
    harness.events().onEnded();
    expect(await secondLoad).toBe("https://phone-reachable.test/api/assets/b0c1.mp3");
    expect(harness.requests.map((request) => request.input)).toEqual([
      { markdown: "First.\n\nSecond.", blockIndex: 0 },
      { markdown: "First.\n\nSecond.", blockIndex: 0, chunkIndex: 1 },
      { markdown: "First.\n\nSecond.", blockIndex: 1 },
    ]);

    const lastLoad = harness.nextLoad();
    harness.requests[2]!.reply.resolve(chunk(1, 0, 1));
    harness.events().onEnded();
    expect(await lastLoad).toBe("https://phone-reachable.test/api/assets/b1c0.mp3");
    expect(harness.requests).toHaveLength(3);

    harness.events().onEnded();
    expect(harness.player.getSession()).toBeNull();
    expect(harness.audio.release).toHaveBeenCalledOnce();
  });

  it("asks before an expensive read unless the whole reply is cached", async () => {
    const declined = createHarness({ prepare: prepared(20_000, false), confirm: false });
    const asked = declined.nextConfirm();
    declined.start();
    await asked;
    expect(declined.player.getSession()?.status).toBe("confirming");
    await declined.confirmCost.mock.results[0]!.value;
    expect(declined.confirmCost).toHaveBeenCalledWith(20_000);
    expect(declined.player.getSession()).toBeNull();
    expect(declined.requests).toEqual([]);

    const cached = createHarness({ prepare: prepared(20_000, true) });
    const cachedRequest = cached.nextRequest();
    cached.start();
    await cachedRequest;
    expect(cached.confirmCost).not.toHaveBeenCalled();

    const regenerated = createHarness({ prepare: prepared(20_000, true) });
    const regeneratedRequest = regenerated.nextRequest();
    regenerated.start(true);
    await regeneratedRequest;
    expect(regenerated.confirmCost).toHaveBeenCalledOnce();
    expect(regenerated.requests[0]!.input.regenerate).toBe(true);
  });

  it("stop interrupts in-flight synthesis and ignores its late result", async () => {
    const harness = createHarness({ prepare: prepared(100, false) });
    const request = harness.nextRequest();
    harness.start();
    await request;
    harness.player.stop();
    expect(harness.requests[0]!.signal.aborted).toBe(true);
    expect(harness.player.getSession()).toBeNull();

    harness.requests[0]!.reply.resolve(chunk(0, 0, 1));
    await harness.requests[0]!.reply.promise;
    expect(harness.audio.load).not.toHaveBeenCalled();
  });

  it("reports the read aloud failure reason and stops", async () => {
    const rateLimited = createHarness({
      prepare: AsyncResult.failure(Cause.fail(new ReadAloudError({ reason: "rate-limited" }))),
    });
    const rateLimitedReport = rateLimited.nextReport();
    rateLimited.start();
    expect(await rateLimitedReport).toEqual({ kind: "rate-limited" });
    expect(rateLimited.player.getSession()).toBeNull();

    const rejected = createHarness({ prepare: prepared(100, false) });
    const request = rejected.nextRequest();
    rejected.start();
    await request;
    const rejectedReport = rejected.nextReport();
    rejected.requests[0]!.reply.resolve(
      AsyncResult.failure(
        Cause.fail(new ReadAloudError({ reason: "provider-failed", status: 401 })),
      ),
    );
    expect(await rejectedReport).toEqual({ kind: "provider-failed", status: 401 });
    expect(rejected.player.getSession()).toBeNull();
  });

  it("pauses when another player takes the audio session and resumes on toggle", async () => {
    const harness = createHarness({ prepare: prepared(100, false, 1) });
    const request = harness.nextRequest();
    harness.start();
    await request;
    harness.setPlayStarts(false);
    const load = harness.nextLoad();
    harness.requests[0]!.reply.resolve(chunk(0, 0, 1));
    await load;
    await harness.audio.play.mock.results[0]!.value;
    expect(harness.player.getSession()?.status).toBe("paused");

    harness.setPlayStarts(true);
    harness.player.toggle();
    expect(harness.player.getSession()?.status).toBe("playing");
    harness.events().onInterrupted();
    expect(harness.player.getSession()?.status).toBe("paused");
    harness.player.toggle();
    expect(harness.audio.play).toHaveBeenCalledTimes(3);
  });
});
