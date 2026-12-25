import type { ReadAloudBlockTimeline } from "@t3tools/client-runtime/state/readAloud";
import type { ReadAloudBlock } from "@t3tools/contracts";
import type { ReadAloudLeaf, ReadAloudRange } from "react-native-enriched-markdown";
import { describe, expect, it, vi } from "vite-plus/test";

import type { ReadAloudSession } from "./readAloudPlayer";
import { createReadAloudSurface, type ReadAloudView } from "./readAloudSurface";

const markdown = "First **bold** words.\n\n```ts\nconst x = 1;\n```\n\nLast [link](https://x.test) here.";

const blockOf = (kind: ReadAloudBlock["kind"], source: string): ReadAloudBlock => ({
  kind,
  sourceStart: markdown.indexOf(source),
  sourceEnd: markdown.indexOf(source) + source.length,
});

const blocks = [
  blockOf("paragraph", "First **bold** words."),
  blockOf("code", "```ts\nconst x = 1;\n```"),
  blockOf("paragraph", "Last [link](https://x.test) here."),
];

/** One verbatim segment over the block; each spoken word starts a second after the last. */
function timeline(block: ReadAloudBlock, spokenText: string): ReadAloudBlockTimeline {
  const words = [...spokenText.matchAll(/\S+/g)].map((match, index) => ({
    spokenStart: match.index,
    spokenEnd: match.index + match[0].length,
    startSeconds: index,
    endSeconds: index + 0.9,
  }));
  return {
    spokenText,
    chunkCount: 1,
    chunks: [{ audioUrl: "/a.mp3", startSeconds: 0, durationSeconds: words.length }],
    words,
    segments: [
      {
        kind: "verbatim",
        sourceStart: block.sourceStart,
        sourceEnd: block.sourceEnd,
        spokenStart: 0,
        spokenEnd: spokenText.length,
      },
    ],
    durationSeconds: words.length,
  };
}

const session = (blockIndex: number, speech: ReadAloudBlockTimeline | null): ReadAloudSession => ({
  key: "thread\u0000message",
  threadKey: "thread",
  messageId: "message",
  markdown,
  status: "playing",
  blocks,
  blockIndex,
  speech: blocks.map((_, index) => (index === blockIndex ? speech : null)),
  loaded: { block: blockIndex, chunk: 0 },
});

/** What native reports for the markdown above: a link shows its text only. */
const leaves: ReadonlyArray<ReadAloudLeaf> = [
  { kind: "text", text: "First bold words." },
  { kind: "code", text: "const x = 1;" },
  { kind: "text", text: "Last link here." },
];

function harness() {
  const calls: Array<readonly [ReadAloudRange | null, ReadAloudRange | null]> = [];
  const view: ReadAloudView = {
    requestReadAloudText: vi.fn(),
    setReadAloudHighlight: (block, word) => {
      calls.push([block, word]);
    },
    clearReadAloudHighlight: vi.fn(),
    measureInWindow: (callback) => callback(0, 100, 300, 400),
  };
  const follow = vi.fn();
  const seekToOffset = vi.fn();
  const surface = createReadAloudSurface({ follow, seekToOffset });
  surface.setView(view);
  const shown = (range: ReadAloudRange | null) =>
    range === null ? null : leaves[range.leaf]?.text.slice(range.start, range.end);
  return {
    surface,
    view,
    follow,
    seekToOffset,
    last: () => {
      const call = calls.at(-1);
      return call === undefined ? undefined : { block: shown(call[0]), word: shown(call[1]) };
    },
    calls,
  };
}

describe("createReadAloudSurface", () => {
  it("asks native for its text, then tints the block and the spoken word in the right leaf", () => {
    const { surface, view, last } = harness();
    const first = timeline(blocks[0]!, "First bold words.");
    surface.update({ session: session(0, first), word: 1 });
    expect(view.requestReadAloudText).toHaveBeenCalledOnce();
    expect(last()).toBeUndefined();

    surface.leavesChanged(leaves);
    expect(last()).toEqual({ block: "First bold words.", word: "bold" });

    const third = timeline(blocks[2]!, "Last link here.");
    surface.update({ session: session(2, third), word: 2 });
    expect(last()).toEqual({ block: "Last link here.", word: "here." });
  });

  it("tints a code block's leaf for its block", () => {
    const { surface, calls } = harness();
    surface.leavesChanged(leaves);
    surface.update({ session: session(1, null), word: -1 });
    expect(calls.at(-1)?.[0]?.leaf).toBe(1);
    expect(calls.at(-1)?.[1]).toBeNull();
  });

  it("sends nothing when the word does not change what is shown", () => {
    const { surface, calls } = harness();
    surface.leavesChanged(leaves);
    const first = timeline(blocks[0]!, "First bold words.");
    surface.update({ session: session(0, first), word: 0 });
    surface.update({ session: session(0, first), word: 0 });
    expect(calls).toHaveLength(1);
  });

  it("jumps to the tapped block while playing, and not while paused", () => {
    const { surface, seekToOffset } = harness();
    surface.leavesChanged(leaves);
    const first = timeline(blocks[0]!, "First bold words.");
    surface.update({ session: { ...session(0, first), status: "paused" }, word: 0 });
    surface.textPressed({ leaf: 2, offset: 1 });
    expect(seekToOffset).not.toHaveBeenCalled();

    surface.update({ session: session(0, first), word: 0 });
    surface.textPressed({ leaf: 2, offset: 1 });
    expect(seekToOffset).toHaveBeenCalledWith(markdown.indexOf("Last"));
  });

  it("follows the word's line in window coordinates, and a block only when it is new", () => {
    const { surface, follow } = harness();
    surface.leavesChanged(leaves);
    surface.update({ session: session(0, null), word: -1 });
    surface.rectChanged({ y: 20, height: 18, word: false });
    expect(follow).toHaveBeenLastCalledWith("thread", {
      top: 120,
      height: 18,
      blockOnly: true,
      newBlock: true,
    });
    surface.rectChanged({ y: 40, height: 18, word: true });
    expect(follow).toHaveBeenLastCalledWith("thread", {
      top: 140,
      height: 18,
      blockOnly: false,
      newBlock: false,
    });
  });

  it("clears the tint when reading stops", () => {
    const { surface, view } = harness();
    surface.leavesChanged(leaves);
    surface.update({ session: session(0, timeline(blocks[0]!, "First bold words.")), word: 0 });
    surface.update(null);
    expect(view.clearReadAloudHighlight).toHaveBeenCalledOnce();
  });
});
