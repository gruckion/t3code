import type { ReadAloudSynthesizeResult } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { appendReadAloudChunk } from "./readAloud.ts";

const chunk = (
  chunkIndex: number,
  chunkStart: number,
  words: ReadAloudSynthesizeResult["words"],
): ReadAloudSynthesizeResult => ({
  spokenText: "One two. Three four.",
  chunkIndex,
  chunkCount: 2,
  chunkStart,
  chunkEnd: chunkIndex === 0 ? 8 : 20,
  audioUrl: `/api/assets/token/${chunkIndex}.mp3`,
  durationSeconds: 1.5,
  words,
  segments: [],
});

describe("appendReadAloudChunk", () => {
  it("shifts each chunk's word times by the audio before it and ignores out-of-order chunks", () => {
    const first = chunk(0, 0, [
      { spokenStart: 0, spokenEnd: 3, startSeconds: 0, endSeconds: 0.4 },
      { spokenStart: 4, spokenEnd: 8, startSeconds: 0.5, endSeconds: 1.2 },
    ]);
    const second = chunk(1, 9, [
      { spokenStart: 9, spokenEnd: 14, startSeconds: 0.1, endSeconds: 0.6 },
    ]);
    const timeline = appendReadAloudChunk(appendReadAloudChunk(null, first), second);
    expect(timeline.durationSeconds).toBe(3);
    expect(timeline.chunks.map((entry) => entry.startSeconds)).toEqual([0, 1.5]);
    expect(timeline.words.at(-1)).toEqual({
      spokenStart: 9,
      spokenEnd: 14,
      startSeconds: 1.6,
      endSeconds: 2.1,
    });
    expect(appendReadAloudChunk(null, second).chunks).toEqual([]);
    expect(appendReadAloudChunk(timeline, second)).toBe(timeline);
  });
});
