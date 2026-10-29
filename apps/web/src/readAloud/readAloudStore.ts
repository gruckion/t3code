import type { ReadAloudBlock } from "@t3tools/contracts";
import type { ReadAloudBlockTimeline } from "@t3tools/client-runtime/state/readAloud";
import { create } from "zustand";

/** Blocks and per-block timelines stay in state so follow-along highlighting can map words. */
export interface ReadAloudSession {
  readonly key: string;
  readonly threadKey: string;
  readonly messageId: string;
  readonly markdown: string;
  readonly status: "confirming" | "loading" | "playing" | "paused";
  readonly blocks: ReadonlyArray<ReadAloudBlock>;
  readonly blockIndex: number;
  readonly chunkIndex: number;
  readonly speech: ReadonlyArray<ReadAloudBlockTimeline | null>;
}

export const useReadAloudStore = create<{ readonly session: ReadAloudSession | null }>(() => ({
  session: null,
}));

export const readAloudSessionKey = (threadKey: string, messageId: string) =>
  `${threadKey}\u0000${messageId}`;
