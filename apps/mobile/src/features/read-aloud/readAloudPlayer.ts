import {
  READ_ALOUD_CONFIRM_CHARS,
  type EnvironmentId,
  type ReadAloudPrepareResult,
  type ReadAloudSynthesizeInput,
  type ReadAloudSynthesizeResult,
} from "@t3tools/contracts";
import { readAloudFailureReason } from "@t3tools/client-runtime/state/readAloud";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type * as Cause from "effect/Cause";

export type ReadAloudStatus = "confirming" | "loading" | "playing" | "paused";

export interface ReadAloudSession {
  readonly key: string;
  readonly threadKey: string;
  readonly status: ReadAloudStatus;
  readonly blockIndex: number;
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
  /** Buffers a source that a later `load` plays without a gap. */
  readonly preload: (url: string) => void;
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
  readonly confirmCost: (spokenChars: number) => Promise<boolean>;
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

interface Position {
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
  blockCount: number;
  paused: boolean;
  /** The current chunk's audio is loaded, so resuming can play it at once. */
  loaded: boolean;
}

const positionKey = ({ block, chunk }: Position) => `${block}:${chunk}`;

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
    if (position.block >= run.blockCount || run.requests.has(positionKey(position))) return;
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
    if (position.block >= run.blockCount) return stop();
    request(run, position);
    run.loaded = false;
    updateSession(run, {
      blockIndex: position.block,
      ...(run.paused ? {} : { status: "loading" }),
    });
    const pending = run.requests.get(positionKey(position));
    if (pending === undefined) return;
    const result = await pending;
    if (current !== run) return;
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
    // Generate the next chunk while this one plays, and buffer its audio once it exists.
    void request(run, next)?.then((nextResult) => {
      if (current !== run || nextResult._tag !== "Success") return;
      const nextUrl = deps.resolveAudioUrl(run.environmentId, nextResult.value.audioUrl);
      if (nextUrl !== null) deps.audio.preload(nextUrl);
    });
    deps.audio.load(url, playbackRate, {
      onEnded: () => {
        if (current === run) void playChunk(run, next);
      },
      onError: () => fail(run, { kind: "playback-failed" }),
      onInterrupted: () => {
        if (current !== run) return;
        run.paused = true;
        updateSession(run, { status: "paused" });
      },
    });
    run.loaded = true;
    if (!run.paused) await resume(run);
  };

  const prepare = async (run: Run) => {
    const prepared = await deps.prepare(run.environmentId, run.markdown, run.controller.signal);
    if (current !== run) return;
    if (prepared._tag === "Failure") {
      if (isAtomCommandInterrupted(prepared)) return stop();
      return fail(run, failureProblem(prepared));
    }
    const { blocks, spokenChars, cached } = prepared.value;
    if (blocks.length === 0) return stop();
    run.blockCount = blocks.length;
    if (spokenChars > READ_ALOUD_CONFIRM_CHARS && (run.regenerate || !cached)) {
      updateSession(run, { status: "confirming" });
      const confirmed = await deps.confirmCost(spokenChars);
      if (current !== run) return;
      if (!confirmed) return stop();
    }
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
        blockCount: 0,
        paused: false,
        loaded: false,
      };
      current = run;
      playbackRate = input.playbackRate;
      setSession({ key: run.key, threadKey: input.threadKey, status: "loading", blockIndex: 0 });
      void prepare(run);
    },
    toggle() {
      const run = current;
      if (run === null || session?.status === "confirming") return;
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
