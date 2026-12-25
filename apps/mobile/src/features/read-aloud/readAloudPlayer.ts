import {
  type EnvironmentId,
  type ReadAloudBlock,
  type ReadAloudPrepareResult,
  type ReadAloudSynthesizeInput,
  type ReadAloudSynthesizeResult,
} from "@t3tools/contracts";
import {
  appendReadAloudChunk,
  readAloudFailureReason,
  type ReadAloudBlockTimeline,
} from "@t3tools/client-runtime/state/readAloud";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type * as Cause from "effect/Cause";

export type ReadAloudStatus = "loading" | "playing" | "paused";

export interface ReadAloudSession {
  readonly key: string;
  readonly threadKey: string;
  readonly messageId: string;
  readonly markdown: string;
  readonly status: ReadAloudStatus;
  readonly blocks: ReadonlyArray<ReadAloudBlock>;
  readonly blockIndex: number;
  /** One timeline per block, null until its first chunk arrives. */
  readonly speech: ReadonlyArray<ReadAloudBlockTimeline | null>;
  /** The block and chunk whose audio is loaded, or null while the next one loads. */
  readonly loaded: Position | null;
}

export type ReadAloudProblem =
  | { readonly kind: "not-configured" }
  | { readonly kind: "rate-limited" }
  | { readonly kind: "provider-failed"; readonly status: number | null }
  | { readonly kind: "cleaner-failed" }
  | { readonly kind: "unreachable" }
  | { readonly kind: "playback-failed" }
  | { readonly kind: "unknown"; readonly message: string | null };

export interface ReadAloudAudioEvents {
  readonly onEnded: () => void;
  readonly onError: () => void;
  /** Another player or the recorder took the audio session. */
  readonly onInterrupted: () => void;
}

export interface ReadAloudAudio {
  /** Replaces the source; `events` apply until the next load or release. */
  readonly load: (url: string, playbackRate: number, events: ReadAloudAudioEvents) => void;
  /** Resolves false when the audio session is unavailable, for example while recording. */
  readonly play: () => Promise<boolean>;
  readonly pause: () => void;
  readonly setPlaybackRate: (rate: number) => void;
  /** Seconds into the loaded audio. */
  readonly currentTime: () => number;
  readonly release: () => void;
}

export interface ReadAloudPlayerDeps {
  readonly prepare: (
    environmentId: EnvironmentId,
    markdown: string,
    signal: AbortSignal,
  ) => Promise<AtomCommandResult<ReadAloudPrepareResult, unknown>>;
  readonly synthesize: (
    environmentId: EnvironmentId,
    input: ReadAloudSynthesizeInput,
    signal: AbortSignal,
  ) => Promise<AtomCommandResult<ReadAloudSynthesizeResult, unknown>>;
  /** Resolves the signed `/api/assets` path against the environment's current HTTP origin. */
  readonly resolveAudioUrl: (environmentId: EnvironmentId, audioUrl: string) => string | null;
  readonly audio: ReadAloudAudio;
  readonly report: (problem: ReadAloudProblem) => void;
}

export interface ReadAloudStartInput {
  readonly environmentId: EnvironmentId;
  readonly threadKey: string;
  readonly messageId: string;
  readonly markdown: string;
  readonly regenerate: boolean;
  readonly playbackRate: number;
}

export const readAloudSessionKey = (threadKey: string, messageId: string) =>
  `${threadKey}\u0000${messageId}`;

export interface Position {
  readonly block: number;
  readonly chunk: number;
}

interface Run {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly markdown: string;
  readonly regenerate: boolean;
  /** Aborted on stop, which interrupts in-flight prepare and synthesize calls. */
  readonly controller: AbortController;
  readonly requests: Map<string, Promise<AtomCommandResult<ReadAloudSynthesizeResult, unknown>>>;
  blocks: ReadonlyArray<ReadAloudBlock>;
  /** Bumped by a jump, so callbacks of the position it left do nothing. */
  generation: number;
  paused: boolean;
  /** The current chunk's audio is loaded, so resuming can play it at once. */
  loaded: boolean;
}

const positionKey = ({ block, chunk }: Position) => `${block}:${chunk}`;

/** The first block that ends after `offset`; past the last block, the last block. */
const blockAtOffset = (blocks: ReadonlyArray<ReadAloudBlock>, offset: number) => {
  const index = blocks.findIndex((block) => block.sourceEnd > offset);
  return index === -1 ? Math.max(0, blocks.length - 1) : index;
};

function failureProblem(result: { readonly cause: Cause.Cause<unknown> }): ReadAloudProblem {
  const error = squashAtomCommandFailure(result);
  const reason = readAloudFailureReason(error);
  if (reason === "provider-failed") {
    const status =
      typeof error === "object" &&
      error !== null &&
      "status" in error &&
      typeof error.status === "number"
        ? error.status
        : null;
    return { kind: "provider-failed", status };
  }
  if (reason !== null) return { kind: reason };
  return { kind: "unknown", message: error instanceof Error ? error.message : null };
}

/**
 * One reply at a time, block by block and chunk by chunk. At most two synthesize calls are in
 * flight: the chunk playing and the one after it.
 */
export function createReadAloudPlayer(deps: ReadAloudPlayerDeps) {
  let current: Run | null = null;
  let session: ReadAloudSession | null = null;
  let playbackRate = 1;
  const listeners = new Set<() => void>();

  const setSession = (next: ReadAloudSession | null) => {
    session = next;
    for (const listener of listeners) listener();
  };

  const updateSession = (run: Run, patch: Partial<ReadAloudSession>) => {
    if (current !== run || session?.key !== run.key) return;
    setSession({ ...session, ...patch });
  };

  const stop = () => {
    const run = current;
    current = null;
    run?.controller.abort();
    if (run !== null) deps.audio.release();
    if (session !== null) setSession(null);
  };

  const fail = (run: Run, problem: ReadAloudProblem) => {
    if (current !== run) return;
    stop();
    deps.report(problem);
  };

  const request = (run: Run, position: Position) => {
    if (position.block >= run.blocks.length || run.requests.has(positionKey(position))) return;
    const pending = deps.synthesize(
      run.environmentId,
      {
        markdown: run.markdown,
        blockIndex: position.block,
        ...(position.chunk > 0 ? { chunkIndex: position.chunk } : {}),
        ...(run.regenerate ? { regenerate: true } : {}),
      },
      run.controller.signal,
    );
    run.requests.set(positionKey(position), pending);
    return pending;
  };

  const resume = async (run: Run) => {
    updateSession(run, { status: "playing" });
    const started = await deps.audio.play();
    if (current !== run || started) return;
    // The session is busy, for example with dictation; keep the reply so a tap can retry.
    run.paused = true;
    updateSession(run, { status: "paused" });
  };

  const playChunk = async (run: Run, position: Position): Promise<void> => {
    if (position.block >= run.blocks.length) return stop();
    const generation = run.generation;
    const live = () => current === run && run.generation === generation;
    request(run, position);
    run.loaded = false;
    updateSession(run, {
      blockIndex: position.block,
      loaded: null,
      ...(run.paused ? {} : { status: "loading" }),
    });
    const pending = run.requests.get(positionKey(position));
    if (pending === undefined) return;
    const result = await pending;
    if (!live()) return;
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return stop();
      return fail(run, failureProblem(result));
    }
    const chunk = result.value;
    const next: Position =
      position.chunk + 1 < chunk.chunkCount
        ? { block: position.block, chunk: position.chunk + 1 }
        : { block: position.block + 1, chunk: 0 };
    const url = deps.resolveAudioUrl(run.environmentId, chunk.audioUrl);
    if (url === null) return fail(run, { kind: "unreachable" });
    // Generate the next chunk while this one plays.
    request(run, next);
    if (session?.key === run.key) {
      const speech = session.speech.map((timeline, index) =>
        index === position.block ? appendReadAloudChunk(timeline, chunk) : timeline,
      );
      updateSession(run, { speech });
    }
    try {
      deps.audio.load(url, playbackRate, {
        onEnded: () => {
          if (live()) void playChunk(run, next);
        },
        onError: () => {
          if (live()) fail(run, { kind: "playback-failed" });
        },
        onInterrupted: () => {
          if (!live()) return;
          run.paused = true;
          updateSession(run, { status: "paused" });
        },
      });
    } catch {
      // A native player error throws here; without this the button would spin forever.
      return fail(run, { kind: "playback-failed" });
    }
    run.loaded = true;
    updateSession(run, { loaded: position });
    if (!run.paused) await resume(run);
  };

  const prepare = async (run: Run) => {
    const prepared = await deps.prepare(run.environmentId, run.markdown, run.controller.signal);
    if (current !== run) return;
    if (prepared._tag === "Failure") {
      if (isAtomCommandInterrupted(prepared)) return stop();
      return fail(run, failureProblem(prepared));
    }
    const { blocks } = prepared.value;
    if (blocks.length === 0) return stop();
    run.blocks = blocks;
    updateSession(run, { blocks, speech: blocks.map(() => null) });
    await playChunk(run, { block: 0, chunk: 0 });
  };

  return {
    start(input: ReadAloudStartInput) {
      stop();
      const run: Run = {
        key: readAloudSessionKey(input.threadKey, input.messageId),
        environmentId: input.environmentId,
        markdown: input.markdown,
        regenerate: input.regenerate,
        controller: new AbortController(),
        requests: new Map(),
        blocks: [],
        generation: 0,
        paused: false,
        loaded: false,
      };
      current = run;
      playbackRate = input.playbackRate;
      setSession({
        key: run.key,
        threadKey: input.threadKey,
        messageId: input.messageId,
        markdown: input.markdown,
        status: "loading",
        blocks: [],
        blockIndex: 0,
        speech: [],
        loaded: null,
      });
      void prepare(run);
    },
    toggle() {
      const run = current;
      if (run === null) return;
      if (run.paused) {
        run.paused = false;
        if (run.loaded) void resume(run);
        else updateSession(run, { status: "loading" });
        return;
      }
      run.paused = true;
      deps.audio.pause();
      updateSession(run, { status: "paused" });
    },
    stop,
    /** Jumps the reply being read to the block holding a markdown offset, and plays. */
    seekToOffset(offset: number) {
      const run = current;
      if (run === null || run.blocks.length === 0) return;
      run.generation += 1;
      run.paused = false;
      deps.audio.pause();
      void playChunk(run, { block: blockAtOffset(run.blocks, offset), chunk: 0 });
    },
    currentTime: () => deps.audio.currentTime(),
    getPlaybackRate: () => playbackRate,
    stopInThread(threadKey: string) {
      if (session?.threadKey === threadKey) stop();
    },
    setPlaybackRate(rate: number) {
      playbackRate = rate;
      if (current !== null) deps.audio.setPlaybackRate(rate);
    },
    getSession: () => session,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type ReadAloudPlayer = ReturnType<typeof createReadAloudPlayer>;
