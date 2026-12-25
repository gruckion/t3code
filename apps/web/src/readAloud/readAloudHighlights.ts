import type { ReadAloudBlockTimeline } from "@t3tools/client-runtime/state/readAloud";

import { buildReadAloudCues, readAloudWordAt, type ReadAloudCues } from "@t3tools/shared/readAloudCues";
import {
  collectVisibleText,
  findMessageMarkdownRoot,
  findSpeechElement,
  sourceOffsetAtPoint,
  visibleRange,
  type SpeechElement,
  type VisibleText,
} from "./readAloudDom";
import { useReadAloudStore, type ReadAloudSession } from "./readAloudStore";

const BLOCK_HIGHLIGHT = "t3-read-aloud-block";
const WORD_HIGHLIGHT = "t3-read-aloud-word";
/** After the user scrolls, following waits this long and for the reading position to be in view. */
const FOLLOW_PAUSE_MS = 3_000;
/** The word stays in the middle 60% of the timeline; leaving it scrolls it to 40%. */
const FOLLOW_BAND_TOP = 0.2;
const FOLLOW_BAND_BOTTOM = 0.8;
const FOLLOW_TARGET = 0.4;
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);
const NOT_A_JUMP_SELECTOR =
  "a, button, input, label, summary, [role=button], [data-thread-find-ignore]";

export interface ReadAloudPlaybackControls {
  readonly audio: HTMLAudioElement;
  /** The block and chunk whose audio the element holds, or null while the next one loads. */
  readonly loaded: () => { readonly block: number; readonly chunk: number } | null;
  readonly seekToOffset: (offset: number) => void;
}

interface Mapping {
  readonly key: string;
  readonly blockIndex: number;
  readonly speech: ReadAloudBlockTimeline | null;
  readonly root: HTMLElement;
  readonly target: SpeechElement | null;
  readonly text: VisibleText | null;
  readonly cues: ReadAloudCues | null;
  readonly blockRange: Range | null;
}

let controls: ReadAloudPlaybackControls | null = null;
let highlights: { readonly block: Highlight; readonly word: Highlight } | null = null;
let mapping: Mapping | null = null;
/** The painted word index; null forces the next paint. */
let paintedWord: number | null = null;
let timer: number | null = null;
let observer: MutationObserver | null = null;
let frame: number | null = null;
let scroller: HTMLElement | null = null;
let userScrolledAt: number | null = null;
let followRequested = false;
/** The block range last scrolled to when no word could be highlighted. */
let followedBlock: Range | null = null;

const highlightSupported = () =>
  typeof CSS !== "undefined" && CSS.highlights !== undefined && typeof Highlight !== "undefined";

/** Starts following the player's audio; the player calls it once, when it creates its element. */
export function attachReadAloudHighlights(next: ReadAloudPlaybackControls): void {
  if (controls !== null || !highlightSupported()) return;
  controls = next;
  // Each one moves the audio clock or the playing chunk, so the word is found again.
  for (const type of ["play", "playing", "pause", "seeked", "ratechange", "loadedmetadata"]) {
    next.audio.addEventListener(type, tick);
  }
  useReadAloudStore.subscribe((state, previous) => sessionChanged(state.session, previous.session));
}

/** Scrolls to the reading position again, after the user asked for it by starting or jumping. */
export function followReadAloud(): void {
  userScrolledAt = null;
  followRequested = true;
  paintedWord = null;
  tick();
}

function currentSpeech(session: ReadAloudSession): ReadAloudBlockTimeline | null {
  const speech = session.speech[session.blockIndex];
  return speech === undefined ? null : speech;
}

function sessionChanged(session: ReadAloudSession | null, previous: ReadAloudSession | null) {
  if (session === null) {
    deactivate();
    return;
  }
  if (highlights === null) activate();
  if (previous?.key !== session.key) mapping = null;
  if (
    mapping === null ||
    mapping.key !== session.key ||
    mapping.blockIndex !== session.blockIndex ||
    mapping.speech !== currentSpeech(session)
  ) {
    remap(session);
  }
  tick();
}

function activate() {
  const block = new Highlight();
  const word = new Highlight();
  // Thread find paints over read aloud where they overlap.
  block.priority = -2;
  word.priority = -1;
  highlights = { block, word };
  CSS.highlights.set(BLOCK_HIGHLIGHT, block);
  CSS.highlights.set(WORD_HIGHLIGHT, word);
  // LegendList recycles rows, which leaves the ranges on detached nodes; find them again.
  observer = new MutationObserver(recheckSoon);
  observer.observe(document.body, { childList: true, subtree: true });
  document.addEventListener("click", jumpToClick);
}

function deactivate() {
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
  if (frame !== null) cancelAnimationFrame(frame);
  frame = null;
  observer?.disconnect();
  observer = null;
  document.removeEventListener("click", jumpToClick);
  watchScroller(null);
  if (highlights !== null) {
    if (CSS.highlights.get(BLOCK_HIGHLIGHT) === highlights.block) {
      CSS.highlights.delete(BLOCK_HIGHLIGHT);
    }
    if (CSS.highlights.get(WORD_HIGHLIGHT) === highlights.word)
      CSS.highlights.delete(WORD_HIGHLIGHT);
  }
  highlights = null;
  mapping = null;
  paintedWord = null;
  userScrolledAt = null;
  followRequested = false;
  followedBlock = null;
}

function remap(session: ReadAloudSession) {
  paintedWord = null;
  const block = session.blocks[session.blockIndex];
  const root = findMessageMarkdownRoot(session.messageId);
  if (block === undefined || root === null) {
    mapping = null;
    return;
  }
  watchScroller(root.closest<HTMLElement>(".messages-timeline-scroll"));
  const speech = currentSpeech(session);
  const target = findSpeechElement(root, block.sourceStart);
  if (target === null) {
    mapping = {
      key: session.key,
      blockIndex: session.blockIndex,
      speech,
      root,
      target,
      text: null,
      cues: null,
      blockRange: null,
    };
    return;
  }
  const text = collectVisibleText(target.element, block);
  const cues = buildReadAloudCues({
    markdown: session.markdown,
    block,
    element: target,
    visible: text.words,
    speech,
  });
  mapping = {
    key: session.key,
    blockIndex: session.blockIndex,
    speech,
    root,
    target,
    text,
    cues,
    blockRange: cues.block === null ? null : visibleRange(text, cues.block, target.element),
  };
}

// A block with no text yet (Shiki still loading, a closed disclosure) is looked up again too.
const isStale = (current: Mapping) =>
  !current.root.isConnected ||
  current.text === null ||
  current.text.nodes.length === 0 ||
  current.text.nodes.some((node) => !node.isConnected);

function recheckSoon() {
  if (frame !== null) return;
  // One frame per burst of mutations, not a loop.
  frame = requestAnimationFrame(() => {
    frame = null;
    const session = useReadAloudStore.getState().session;
    if (session === null || (mapping !== null && !isStale(mapping))) return;
    remap(session);
    tick();
  });
}

function tick() {
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
  const session = useReadAloudStore.getState().session;
  if (session === null || controls === null) return;
  const { audio } = controls;
  const speech = currentSpeech(session);
  const loaded = controls.loaded();
  const chunk =
    speech !== null && loaded !== null && loaded.block === session.blockIndex
      ? speech.chunks[loaded.chunk]
      : undefined;
  if (speech === null || chunk === undefined) {
    paint(-1);
    return;
  }
  const seconds = chunk.startSeconds + audio.currentTime;
  const index = readAloudWordAt(speech.words, seconds);
  paint(index);
  const next = speech.words[index + 1];
  if (audio.paused || next === undefined) return;
  // A timer to the next word's start, from the media clock: no per-frame loop.
  const delay = ((next.startSeconds - seconds) / Math.max(audio.playbackRate, 0.1)) * 1000;
  timer = window.setTimeout(tick, Math.max(0, delay));
}

function paint(index: number) {
  if (highlights === null) return;
  const session = useReadAloudStore.getState().session;
  const current =
    mapping !== null && session !== null && mapping.key === session.key ? mapping : null;
  const blockRange = current === null ? null : current.blockRange;
  if (blockRange === null) highlights.block.clear();
  else if (!highlights.block.has(blockRange)) {
    highlights.block.clear();
    highlights.block.add(blockRange);
  }
  if (index === paintedWord) return;
  paintedWord = index;
  highlights.word.clear();
  const span = current?.cues?.words[index];
  const wordRange =
    span && current?.text && current.target
      ? visibleRange(current.text, span, current.target.element)
      : null;
  if (wordRange !== null) {
    highlights.word.add(wordRange);
    follow(wordRange);
  } else if (blockRange !== followedBlock || followRequested) {
    // Only on a new block: a word missing inside a tall block must not scroll back to its top.
    follow(blockRange);
  }
  followedBlock = blockRange;
}

function follow(range: Range | null) {
  if (range === null || scroller === null) return;
  const rects = range.getClientRects();
  const rect = rects.length > 0 ? rects[0] : range.getBoundingClientRect();
  if (rect === undefined || (rect.width === 0 && rect.height === 0)) return;
  const view = scroller.getBoundingClientRect();
  if (userScrolledAt !== null && !followRequested) {
    if (performance.now() - userScrolledAt < FOLLOW_PAUSE_MS) return;
    // Do not pull the user back; follow again once they scroll the reading position into view.
    if (rect.bottom < view.top || rect.top > view.bottom) return;
    userScrolledAt = null;
  }
  followRequested = false;
  const top = view.top + view.height * FOLLOW_BAND_TOP;
  const bottom = view.top + view.height * FOLLOW_BAND_BOTTOM;
  if (rect.top >= top && rect.bottom <= bottom) return;
  scroller.scrollBy({
    top: rect.top - (view.top + view.height * FOLLOW_TARGET),
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });
}

const markUserScroll = () => {
  userScrolledAt = performance.now();
};
const markScrollKey = (event: KeyboardEvent) => {
  if (SCROLL_KEYS.has(event.key)) markUserScroll();
};
// Dragging the scrollbar targets the scroll element itself.
const markScrollbarDrag = (event: PointerEvent) => {
  if (event.target === scroller) markUserScroll();
};

function watchScroller(next: HTMLElement | null) {
  if (next === scroller) return;
  scroller?.removeEventListener("wheel", markUserScroll);
  scroller?.removeEventListener("touchmove", markUserScroll);
  scroller?.removeEventListener("keydown", markScrollKey);
  scroller?.removeEventListener("pointerdown", markScrollbarDrag);
  scroller = next;
  next?.addEventListener("wheel", markUserScroll, { passive: true });
  next?.addEventListener("touchmove", markUserScroll, { passive: true });
  next?.addEventListener("keydown", markScrollKey);
  next?.addEventListener("pointerdown", markScrollbarDrag);
}

function caretPoint(x: number, y: number): { node: Node; offset: number } | null {
  if (typeof document.caretPositionFromPoint === "function") {
    const position = document.caretPositionFromPoint(x, y);
    return position === null ? null : { node: position.offsetNode, offset: position.offset };
  }
  if (typeof document.caretRangeFromPoint === "function") {
    const range = document.caretRangeFromPoint(x, y);
    return range === null ? null : { node: range.startContainer, offset: range.startOffset };
  }
  return null;
}

/** A plain click on the reply being read jumps to the clicked block. */
function jumpToClick(event: MouseEvent) {
  const session = useReadAloudStore.getState().session;
  if (session === null || session.status !== "playing" || controls === null) return;
  if (event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const target = event.target;
  if (!(target instanceof Element) || target.closest(NOT_A_JUMP_SELECTOR)) return;
  const root = findMessageMarkdownRoot(session.messageId);
  if (root === null || !root.contains(target)) return;
  // Releasing a drag that selected text is not a jump.
  if (window.getSelection()?.isCollapsed === false) return;
  const point = caretPoint(event.clientX, event.clientY);
  if (point === null) return;
  const offset = sourceOffsetAtPoint({
    root,
    markdown: session.markdown,
    node: point.node,
    offset: point.offset,
  });
  if (offset !== null) controls.seekToOffset(offset);
}
