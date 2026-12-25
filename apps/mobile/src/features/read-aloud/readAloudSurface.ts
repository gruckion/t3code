import {
  buildReadAloudCues,
  sourceOffsetFromVisible,
  visibleWords,
  type ReadAloudCues,
  type VisiblePiece,
  type VisibleSpan,
  type VisibleWord,
} from "@t3tools/shared/readAloudCues";
import type {
  ReadAloudHighlightRect,
  ReadAloudLeaf,
  ReadAloudRange,
} from "react-native-enriched-markdown";

import type { ReadAloudBlockTimeline } from "@t3tools/client-runtime/state/readAloud";
import type { ReadAloudPoint } from "./readAloudHighlights";
import type { ReadAloudFollowTarget } from "./readAloudFollow";

/** The native markdown view of one reply; `react-native-enriched-markdown` implements it. */
export interface ReadAloudView {
  readonly requestReadAloudText: () => void;
  readonly setReadAloudHighlight: (
    block: ReadAloudRange | null,
    word: ReadAloudRange | null,
  ) => void;
  readonly clearReadAloudHighlight: () => void;
  readonly measureInWindow: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
}

export interface ReadAloudSurfaceDeps {
  readonly follow: (threadKey: string, target: ReadAloudFollowTarget) => void;
  readonly seekToOffset: (offset: number) => void;
}

interface Mapping {
  readonly key: string;
  readonly blockIndex: number;
  readonly speech: ReadAloudBlockTimeline | null;
  readonly cues: ReadAloudCues;
}

const rangeKey = (range: ReadAloudRange | null) =>
  range === null ? "-" : `${range.leaf}:${range.start}:${range.end}`;

/**
 * Highlights the block being read and the word being spoken in one native markdown view.
 * Native text has no markdown offsets, so the reply's source words are matched against all
 * of its rendered words, in order; a word with no safe match gets no highlight, as on the web.
 */
export function createReadAloudSurface(deps: ReadAloudSurfaceDeps) {
  let view: ReadAloudView | null = null;
  let point: ReadAloudPoint | null = null;
  let pieces: ReadonlyArray<VisiblePiece> | null = null;
  let words: ReadonlyArray<VisibleWord> = [];
  let requested = false;
  let mapping: Mapping | null = null;
  let painted: string | null = null;
  let followedBlock: string | null = null;

  const replyRange = (markdown: string) => ({ sourceStart: 0, sourceEnd: markdown.length });

  const rangeOf = (span: VisibleSpan | null): ReadAloudRange | null => {
    if (span === null || pieces === null) return null;
    const first = words[span.first];
    const last = words[span.last];
    if (first === undefined || last === undefined) return null;
    const leaf = first.startPiece;
    const text = pieces[leaf]?.text;
    if (text === undefined) return null;
    // Native tints one leaf at a time; a span that runs on is cut at its leaf's end.
    const end = last.endPiece === leaf ? last.endOffset : text.length;
    return { leaf, start: first.startOffset, end };
  };

  const clear = () => {
    if (painted !== null) view?.clearReadAloudHighlight();
    painted = null;
  };

  const paint = () => {
    if (point === null || pieces === null) return;
    const { session, word } = point;
    const block = session.blocks[session.blockIndex];
    if (block === undefined) return clear();
    const timeline = session.speech[session.blockIndex];
    const speech = timeline === undefined ? null : timeline;
    if (
      mapping === null ||
      mapping.key !== session.key ||
      mapping.blockIndex !== session.blockIndex ||
      mapping.speech !== speech
    ) {
      mapping = {
        key: session.key,
        blockIndex: session.blockIndex,
        speech,
        cues: buildReadAloudCues({
          markdown: session.markdown,
          block,
          element: replyRange(session.markdown),
          visible: words,
          speech,
        }),
      };
    }
    const { cues } = mapping;
    const blockRange = rangeOf(
      cues.block === "all"
        ? words.length === 0
          ? null
          : { first: 0, last: words.length - 1 }
        : cues.block,
    );
    const wordSpan = word >= 0 ? cues.words[word] : undefined;
    const wordRange = rangeOf(wordSpan === undefined ? null : wordSpan);
    const signature = `${rangeKey(blockRange)}|${rangeKey(wordRange)}`;
    if (signature === painted || view === null) return;
    painted = signature;
    if (blockRange === null && wordRange === null) view.clearReadAloudHighlight();
    else view.setReadAloudHighlight(blockRange, wordRange);
  };

  return {
    /** The native view mounted, or null when it unmounts; a ref callback. */
    setView(next: ReadAloudView | null) {
      view = next;
      // A new native view has no tint and has not reported its text yet.
      requested = false;
      painted = null;
      pieces = null;
      if (next !== null && point !== null) {
        requested = true;
        next.requestReadAloudText();
      }
    },
    /** The reply's reading position changed, or null when it is not being read. */
    update(next: ReadAloudPoint | null) {
      point = next;
      if (next === null) {
        clear();
        mapping = null;
        followedBlock = null;
        return;
      }
      if (!requested && view !== null) {
        // The leaves arrive as an event; painting waits for them.
        requested = true;
        view.requestReadAloudText();
      }
      paint();
    },
    /** Native reported its text, after the request and after each render, which clears the tint. */
    leavesChanged(leaves: ReadonlyArray<ReadAloudLeaf>) {
      pieces = leaves.map((leaf) => ({ text: leaf.text, breakBefore: true }));
      words = visibleWords(pieces);
      mapping = null;
      painted = null;
      paint();
    },
    /** A plain tap while the reply is read jumps to the block that holds the tapped word. */
    textPressed(position: { readonly leaf: number; readonly offset: number }) {
      if (point === null || point.session.status !== "playing" || pieces === null) return;
      const visibleIndex = words.findIndex(
        (word) =>
          word.startPiece > position.leaf ||
          (word.startPiece === position.leaf && word.endOffset > position.offset),
      );
      if (visibleIndex === -1) return;
      const { markdown } = point.session;
      deps.seekToOffset(
        sourceOffsetFromVisible({
          markdown,
          element: replyRange(markdown),
          visible: words,
          visibleIndex,
        }),
      );
    },
    /** The highlighted line moved; `rect` is in the view's coordinates. */
    rectChanged(rect: ReadAloudHighlightRect) {
      if (point === null || view === null) return;
      const { session } = point;
      const block = `${session.key}:${session.blockIndex}`;
      const newBlock = block !== followedBlock;
      followedBlock = block;
      view.measureInWindow((_x, y) => {
        deps.follow(session.threadKey, {
          top: y + rect.y,
          height: rect.height,
          blockOnly: !rect.word,
          newBlock,
        });
      });
    },
  };
}

export type ReadAloudSurface = ReturnType<typeof createReadAloudSurface>;
