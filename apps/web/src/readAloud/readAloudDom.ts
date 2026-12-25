import { THREAD_FIND_BLOCK_TAGS } from "@t3tools/shared/threadFindText";

import {
  sourceOffsetFromVisible,
  visibleWords,
  type VisiblePiece,
  type VisibleSpan,
  type VisibleWord,
} from "@t3tools/shared/readAloudCues";

/** Text a listener never hears: controls, icons, labels added by the UI and math markup. */
const UNSPOKEN_SELECTOR =
  "svg, button, [role=button], [role=toolbar], [data-thread-find-ignore], [aria-hidden=true], [hidden], .katex, script, style, template";

export interface SpeechElement {
  readonly element: HTMLElement;
  readonly sourceStart: number;
  readonly sourceEnd: number;
}

export interface VisibleText {
  readonly nodes: ReadonlyArray<Text>;
  readonly words: ReadonlyArray<VisibleWord>;
}

function speechRange(element: Element): { sourceStart: number; sourceEnd: number } | null {
  const start = Number(element.getAttribute("data-speech-start"));
  const end = Number(element.getAttribute("data-speech-end"));
  if (!element.hasAttribute("data-speech-start") || !Number.isInteger(start)) return null;
  if (!element.hasAttribute("data-speech-end") || !Number.isInteger(end)) return null;
  return { sourceStart: start, sourceEnd: end };
}

/** The rendered markdown of an assistant message in the timeline. */
export function findMessageMarkdownRoot(messageId: string): HTMLElement | null {
  const rows = document.querySelectorAll(
    `[data-timeline-row-kind="message"][data-message-id="${CSS.escape(messageId)}"]`,
  );
  for (const row of rows) {
    const root = row.querySelector(".chat-markdown");
    if (root instanceof HTMLElement) return root;
  }
  return null;
}

/** The innermost tagged element whose markdown range holds `offset`. */
export function findSpeechElement(root: Element, offset: number): SpeechElement | null {
  let best: SpeechElement | null = null;
  for (const element of root.querySelectorAll("[data-speech-start]")) {
    const range = speechRange(element);
    if (range === null || !(element instanceof HTMLElement)) continue;
    if (offset < range.sourceStart || offset >= range.sourceEnd) continue;
    // Document order puts descendants after ancestors, so a tie goes to the inner one.
    if (best === null || range.sourceStart >= best.sourceStart) best = { element, ...range };
  }
  return best;
}

/** The element's text, skipping nested blocks outside `range` such as a nested list. */
export function collectVisibleText(
  element: HTMLElement,
  range: { readonly sourceStart: number; readonly sourceEnd: number },
): VisibleText {
  const nodes: Text[] = [];
  const pieces: VisiblePiece[] = [];
  let breakPending = false;
  const visit = (node: Node) => {
    if (node instanceof Text) {
      nodes.push(node);
      pieces.push({ text: node.data, breakBefore: breakPending });
      breakPending = false;
      return;
    }
    if (!(node instanceof Element)) return;
    if (node !== element) {
      if (node.matches(UNSPOKEN_SELECTOR)) return;
      const nested = speechRange(node);
      if (
        nested !== null &&
        (nested.sourceStart >= range.sourceEnd || nested.sourceEnd <= range.sourceStart)
      ) {
        return;
      }
    }
    const block = THREAD_FIND_BLOCK_TAGS.has(node.tagName.toLowerCase());
    if (block) breakPending = true;
    for (const child of node.childNodes) visit(child);
    if (block) breakPending = true;
  };
  visit(element);
  return { nodes, words: visibleWords(pieces) };
}

/** A Range over visible words, or over all of the element's visible text for `all`. */
export function visibleRange(
  text: VisibleText,
  span: VisibleSpan | "all",
  fallback: HTMLElement,
): Range | null {
  const range = document.createRange();
  if (span === "all") {
    const first = text.nodes[0];
    const last = text.nodes.at(-1);
    if (first === undefined || last === undefined) {
      range.selectNodeContents(fallback);
      return range;
    }
    range.setStart(first, 0);
    range.setEnd(last, last.length);
    return range;
  }
  const start = text.words[span.first];
  const end = text.words[span.last];
  const startNode = start === undefined ? undefined : text.nodes[start.startPiece];
  const endNode = end === undefined ? undefined : text.nodes[end.endPiece];
  if (!start || !end || !startNode || !endNode) return null;
  range.setStart(startNode, start.startOffset);
  range.setEnd(endNode, end.endOffset);
  return range;
}

/** The markdown offset of the word at a DOM point inside a message, for "read from here". */
export function sourceOffsetAtPoint(input: {
  readonly root: HTMLElement;
  readonly markdown: string;
  readonly node: Node;
  readonly offset: number;
}): number | null {
  const start = input.node instanceof Element ? input.node : input.node.parentElement;
  const tagged = start?.closest("[data-speech-start]");
  if (!tagged || !(tagged instanceof HTMLElement) || !input.root.contains(tagged)) return null;
  const range = speechRange(tagged);
  if (range === null) return null;
  const text = collectVisibleText(tagged, range);
  const piece = input.node instanceof Text ? text.nodes.indexOf(input.node) : -1;
  // The first word that ends after the point; an element point starts at the element.
  const visibleIndex =
    piece === -1
      ? 0
      : text.words.findIndex(
          (word) =>
            word.endPiece > piece || (word.endPiece === piece && word.endOffset > input.offset),
        );
  if (visibleIndex === -1) return range.sourceStart;
  return sourceOffsetFromVisible({
    markdown: input.markdown,
    element: range,
    visible: text.words,
    visibleIndex,
  });
}
