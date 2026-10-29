import type { ReadAloudSegment, ReadAloudWord } from "@t3tools/contracts";
import {
  normalizeSpeechWord,
  speechWords,
  spokenWords,
  type SpeechWord,
} from "@t3tools/shared/speechBlocks";

/** A text node's text in document order; `breakBefore` marks a block boundary before it. */
export interface VisiblePiece {
  readonly text: string;
  readonly breakBefore: boolean;
}

/** A word of rendered text; positions are a piece index and an offset in that piece's text. */
export interface VisibleWord {
  readonly norm: string;
  readonly startPiece: number;
  readonly startOffset: number;
  readonly endPiece: number;
  readonly endOffset: number;
}

/** Inclusive indexes into the block's visible words. */
export interface VisibleSpan {
  readonly first: number;
  readonly last: number;
}

export interface ReadAloudCues {
  /** `all` when the element shows only this block; otherwise its words, or null when none matched. */
  readonly block: "all" | VisibleSpan | null;
  /** One entry per timeline word: what to highlight while it is spoken. */
  readonly words: ReadonlyArray<VisibleSpan | null>;
}

interface SourceRange {
  readonly sourceStart: number;
  readonly sourceEnd: number;
}

/** How far ahead a source word may be found; chips and citations add visible words. */
const MATCH_WINDOW = 8;

export function visibleWords(pieces: ReadonlyArray<VisiblePiece>): ReadonlyArray<VisibleWord> {
  const words: VisibleWord[] = [];
  let open: { norm: string; startPiece: number; startOffset: number } | null = null;
  let last: { piece: number; offset: number } | null = null;
  const close = () => {
    if (open !== null && last !== null && open.norm !== "") {
      words.push({ ...open, endPiece: last.piece, endOffset: last.offset });
    }
    open = null;
  };
  pieces.forEach((piece, index) => {
    if (piece.breakBefore) close();
    for (const match of piece.text.matchAll(/\s+|\S+/g)) {
      if (/^\s/.test(match[0])) {
        close();
        continue;
      }
      const norm = normalizeSpeechWord(match[0]);
      open =
        open === null
          ? { norm, startPiece: index, startOffset: match.index }
          : { ...open, norm: open.norm + norm };
      last = { piece: index, offset: match.index + match[0].length };
    }
  });
  close();
  return words;
}

/**
 * The visible word each source word is shown as, or -1. Matches go forward from the last match.
 * Skipping visible words needs the next source word to match right after, so a common word that
 * is missing from the DOM does not claim a later copy of itself.
 */
function anchorSourceWords(
  source: ReadonlyArray<SpeechWord>,
  visible: ReadonlyArray<{ readonly norm: string }>,
): ReadonlyArray<number> {
  const anchors: number[] = [];
  let cursor = 0;
  source.forEach((word, index) => {
    let found = -1;
    const limit = Math.min(visible.length, cursor + MATCH_WINDOW);
    for (let candidate = cursor; candidate < limit; candidate += 1) {
      if (visible[candidate]?.norm !== word.norm) continue;
      const next = source[index + 1];
      if (
        candidate === cursor ||
        next === undefined ||
        visible[candidate + 1]?.norm === next.norm
      ) {
        found = candidate;
      }
      break;
    }
    anchors.push(found);
    if (found !== -1) cursor = found + 1;
  });
  return anchors;
}

const wordsOf = (markdown: string, range: SourceRange) =>
  speechWords(markdown.slice(range.sourceStart, range.sourceEnd)).map((word) => ({
    ...word,
    start: word.start + range.sourceStart,
    end: word.end + range.sourceStart,
  }));

/**
 * Maps a block's spoken words to the words its element shows. `element` is the rendered element's
 * markdown range; it can be wider than the block, as for a list item with a nested list or a long
 * paragraph spoken as several blocks. A word with no safe match gets no highlight.
 */
export function buildReadAloudCues(input: {
  readonly markdown: string;
  readonly block: SourceRange;
  readonly element: SourceRange;
  readonly visible: ReadonlyArray<{ readonly norm: string }>;
  readonly speech: {
    readonly spokenText: string;
    readonly words: ReadonlyArray<ReadAloudWord>;
    readonly segments: ReadonlyArray<ReadAloudSegment>;
  } | null;
}): ReadAloudCues {
  const { markdown, block, element, visible, speech } = input;
  const elementWords = wordsOf(markdown, element);
  const anchors = anchorSourceWords(elementWords, visible);
  const visibleAt = new Map<number, number>();
  elementWords.forEach((word, index) => {
    const anchor = anchors[index];
    if (anchor !== undefined && anchor !== -1) visibleAt.set(word.start, anchor);
  });
  const inside = (word: { start: number; end: number }, range: SourceRange) =>
    word.start >= range.sourceStart && word.end <= range.sourceEnd;
  const blockWords = wordsOf(markdown, block);
  const anchored = blockWords.flatMap((word) => {
    const at = visibleAt.get(word.start);
    return at === undefined ? [] : [at];
  });
  const blockSpan: ReadAloudCues["block"] = elementWords.every((word) => inside(word, block))
    ? "all"
    : anchored.length === 0
      ? null
      : { first: Math.min(...anchored), last: Math.max(...anchored) };
  if (speech === null) return { block: blockSpan, words: [] };

  const spoken = spokenWords(speech.spokenText);
  const cues = new Map<number, VisibleSpan>();
  for (const segment of speech.segments) {
    if (segment.kind === "summary") continue;
    const said = spoken.filter(
      (word) => word.start >= segment.spokenStart && word.end <= segment.spokenEnd,
    );
    const shown = blockWords.filter((word) => inside(word, segment));
    if (segment.kind === "verbatim") {
      // The server paired these words one to one with the same tokenizer.
      if (said.length !== shown.length) continue;
      said.forEach((word, index) => {
        const source = shown[index];
        const at = source === undefined ? undefined : visibleAt.get(source.start);
        if (at !== undefined) cues.set(word.start, { first: at, last: at });
      });
      continue;
    }
    const at = shown.map((word) => visibleAt.get(word.start));
    const indexes = at.filter((index) => index !== undefined);
    if (indexes.length === 0 || indexes.length !== at.length) continue;
    const span = { first: Math.min(...indexes), last: Math.max(...indexes) };
    // Extra visible words inside the span (a chip, say) would be highlighted wrongly.
    if (span.last - span.first + 1 !== indexes.length) continue;
    for (const word of said) cues.set(word.start, span);
  }
  return {
    block: blockSpan,
    words: speech.words.map((word) => {
      const cue = cues.get(word.spokenStart);
      return cue === undefined ? null : cue;
    }),
  };
}

/** Index of the word being spoken at `seconds`: the last one started, or -1 before the first. */
export function readAloudWordAt(words: ReadonlyArray<ReadAloudWord>, seconds: number): number {
  let low = 0;
  let high = words.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const word = words[middle];
    if (word === undefined) break;
    if (word.startSeconds <= seconds) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

/** The markdown offset of the first source word at or after a visible word, for "read from here". */
export function sourceOffsetFromVisible(input: {
  readonly markdown: string;
  readonly element: SourceRange;
  readonly visible: ReadonlyArray<{ readonly norm: string }>;
  readonly visibleIndex: number;
}): number {
  const elementWords = wordsOf(input.markdown, input.element);
  const anchors = anchorSourceWords(elementWords, input.visible);
  const index = anchors.findIndex((anchor) => anchor >= input.visibleIndex);
  const word = index === -1 ? undefined : elementWords[index];
  return word === undefined ? input.element.sourceStart : word.start;
}
