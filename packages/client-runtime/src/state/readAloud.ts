import {
  ReadAloudErrorReason,
  WS_METHODS,
  type ReadAloudSegment,
  type ReadAloudSynthesizeResult,
  type ReadAloudWord,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import type { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { createEnvironmentRpcCommand } from "./runtime.ts";

export function createReadAloudEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    prepare: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:read-aloud:prepare",
      tag: WS_METHODS.readAloudPrepare,
    }),
    synthesize: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:read-aloud:synthesize",
      tag: WS_METHODS.readAloudSynthesize,
    }),
  };
}

const isReadAloudErrorReason = Schema.is(ReadAloudErrorReason);

/**
 * The reason of a squashed `ReadAloudError` failure, or null for any other failure. Structural:
 * a failed RPC's squashed cause is a tagged value, not always a decoded class instance.
 */
export function readAloudFailureReason(error: unknown): ReadAloudErrorReason | null {
  if (typeof error !== "object" || error === null) return null;
  if (!("_tag" in error) || error._tag !== "ReadAloudError") return null;
  if (!("reason" in error) || !isReadAloudErrorReason(error.reason)) return null;
  return error.reason;
}

/** One block's speech so far, on a single timeline: chunk audio plays back to back. */
export interface ReadAloudBlockTimeline {
  readonly spokenText: string;
  readonly chunkCount: number;
  readonly chunks: ReadonlyArray<{
    readonly audioUrl: string;
    readonly startSeconds: number;
    readonly durationSeconds: number;
  }>;
  /** Times are relative to the start of the block's first chunk. */
  readonly words: ReadonlyArray<ReadAloudWord>;
  readonly segments: ReadonlyArray<ReadAloudSegment>;
  readonly durationSeconds: number;
}

/** Appends the next chunk in order; any other chunk leaves the timeline unchanged. */
export function appendReadAloudChunk(
  timeline: ReadAloudBlockTimeline | null,
  chunk: ReadAloudSynthesizeResult,
): ReadAloudBlockTimeline {
  const base: ReadAloudBlockTimeline = timeline ?? {
    spokenText: chunk.spokenText,
    chunkCount: chunk.chunkCount,
    chunks: [],
    words: [],
    segments: chunk.segments,
    durationSeconds: 0,
  };
  if (chunk.chunkIndex !== base.chunks.length) return base;
  const offset = base.durationSeconds;
  return {
    ...base,
    chunks: [
      ...base.chunks,
      { audioUrl: chunk.audioUrl, startSeconds: offset, durationSeconds: chunk.durationSeconds },
    ],
    words: [
      ...base.words,
      ...chunk.words.map((word) => ({
        ...word,
        startSeconds: word.startSeconds + offset,
        endSeconds: word.endSeconds + offset,
      })),
    ],
    durationSeconds: offset + chunk.durationSeconds,
  };
}
