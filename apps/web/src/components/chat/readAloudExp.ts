// THROWAWAY prototype for read-aloud experiments 6 and 7. Not the feature.
// Exposes `window.__readAloudExp` so an automated browser can read the logs.

type HastNode = {
  type?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  position?: { start?: { offset?: number }; end?: { offset?: number } };
  children?: HastNode[];
};

const SPEECH_BLOCK_TAGS = new Set([
  "p",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "table",
  "tr",
  "pre",
  "blockquote",
]);

/** Exp 6.1: tag block elements with their markdown source offsets. Runs after sanitize. */
export function rehypeSpeechOffsets() {
  return (tree: HastNode) => {
    const visit = (node: HastNode) => {
      if (node.type === "element" && node.tagName && SPEECH_BLOCK_TAGS.has(node.tagName)) {
        const start = node.position?.start?.offset;
        const end = node.position?.end?.offset;
        if (start !== undefined && end !== undefined) {
          node.properties = { ...node.properties, dataSpeechStart: start, dataSpeechEnd: end };
        }
      }
      node.children?.forEach(visit);
    };
    visit(tree);
  };
}

// Exp 6.2-6.4 player.

interface Alignment {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}

interface SpeechWord {
  text: string;
  start: number;
  end: number;
  block: number;
  skip: boolean;
}

interface DomToken {
  text: string;
  norm: string;
  range: Range;
}

const CLIPS: ReadonlyArray<{ match: string; clip: string }> = [
  { match: "Emoji acknowledgements: yes, we can support this.", clip: "nonstream-plain-full" },
];

export function readAloudClipFor(text: string): string | null {
  const entry = CLIPS.find((candidate) => text.includes(candidate.match));
  return entry ? entry.clip : null;
}

function wordsFromAlignment(alignment: Alignment, duration: number): SpeechWord[] {
  const words: SpeechWord[] = [];
  let current: SpeechWord | null = null;
  let block = 0;
  let newlines = 0;
  alignment.characters.forEach((ch, i) => {
    if (/\s/u.test(ch)) {
      if (current) words.push(current);
      current = null;
      if (ch === "\n") newlines++;
      return;
    }
    if (!current) {
      if (newlines > 0 && words.length > 0) block++;
      newlines = 0;
      current = {
        text: "",
        start: alignment.character_start_times_seconds[i]!,
        end: alignment.character_end_times_seconds[i]!,
        block,
        skip: false,
      };
    }
    current.text += ch;
    current.end = alignment.character_end_times_seconds[i]!;
  });
  if (current) words.push(current);
  for (const word of words) word.skip = word.end - word.start <= 0 || normalize(word.text) === "";
  const last = words.at(-1);
  if (last) last.end = Math.min(last.end, duration - 0.3);
  return words;
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function leafBlocks(root: Element): Element[] {
  return [...root.querySelectorAll("[data-speech-start]")].filter(
    (el) => el.querySelector("[data-speech-start]") === null,
  );
}

function tokenizeBlock(block: Element): DomToken[] {
  const nodes: { node: Text; start: number; end: number }[] = [];
  let text = "";
  const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest("svg, [data-thread-find-ignore], button")
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const start = text.length;
    if (!(node instanceof Text)) continue;
    text += node.data;
    nodes.push({ node, start, end: text.length });
  }
  const tokens: DomToken[] = [];
  for (const match of text.matchAll(/\S+/gu)) {
    const from = match.index;
    const to = from + match[0].length;
    const startNode = nodes.find((n) => n.end > from);
    const endNode = nodes.find((n) => n.end >= to);
    if (!startNode || !endNode) continue;
    const range = block.ownerDocument.createRange();
    range.setStart(startNode.node, from - startNode.start);
    range.setEnd(endNode.node, to - endNode.start);
    const norm = normalize(match[0]);
    if (norm !== "") tokens.push({ text: match[0], norm, range });
  }
  return tokens;
}

interface Resolved {
  root: Element;
  blocks: Element[];
  blockRanges: Range[];
  wordRanges: (Range | null)[];
  wordTexts: (string | null)[];
  unmatched: number;
  blockCountMismatch: boolean;
}

function findMarkdownRoot(messageId: string): Element | null {
  for (const row of document.querySelectorAll(`[data-message-id="${CSS.escape(messageId)}"]`)) {
    const root = row.querySelector(".chat-markdown");
    if (root) return root;
  }
  return null;
}

function resolve(messageId: string, words: SpeechWord[]): Resolved | null {
  const root = findMarkdownRoot(messageId);
  if (!root) return null;
  const blocks = leafBlocks(root);
  const blockCount = (words.at(-1)?.block ?? -1) + 1;
  const wordRanges: (Range | null)[] = [];
  const wordTexts: (string | null)[] = [];
  let unmatched = 0;
  const tokensByBlock = blocks.map(tokenizeBlock);
  const cursors = blocks.map(() => 0);
  for (const word of words) {
    const tokens = tokensByBlock[word.block];
    const norm = normalize(word.text);
    if (!tokens || word.skip) {
      wordRanges.push(null);
      wordTexts.push(null);
      if (!word.skip) unmatched++;
      continue;
    }
    let found: DomToken | null = null;
    const from = cursors[word.block]!;
    for (let j = from; j < Math.min(tokens.length, from + 8); j++) {
      const token = tokens[j]!;
      if (token.norm === norm || token.norm.startsWith(norm) || norm.startsWith(token.norm)) {
        found = token;
        cursors[word.block] = j + 1;
        break;
      }
    }
    if (!found) unmatched++;
    wordRanges.push(found ? found.range : null);
    wordTexts.push(found ? found.range.toString() : null);
  }
  const blockRanges = blocks.map((block) => {
    const range = document.createRange();
    range.selectNodeContents(block);
    return range;
  });
  return {
    root,
    blocks,
    blockRanges,
    wordRanges,
    wordTexts,
    unmatched,
    blockCountMismatch: blocks.length !== blockCount,
  };
}

type ObserveMode = "mo" | "lazy" | "off";

interface DriftSample {
  i: number;
  word: string;
  start: number;
  currentTime: number;
  drift: number;
  cause: string;
}

interface PlayerState {
  messageId: string | null;
  rowId: string | null;
  audio: HTMLAudioElement | null;
  words: SpeechWord[];
  resolved: Resolved | null;
  current: number;
  timer: ReturnType<typeof setTimeout> | null;
  observer: MutationObserver | null;
  frame: number | null;
  userScrollAt: number;
  scroller: HTMLElement | null;
  drift: DriftSample[];
  events: string[];
  stats: {
    resolves: number;
    staleDetected: number;
    paintsWithoutRange: number;
    autoScrolls: number;
    ticks: number;
  };
}

const state: PlayerState = {
  messageId: null,
  rowId: null,
  audio: null,
  words: [],
  resolved: null,
  current: -1,
  timer: null,
  observer: null,
  frame: null,
  userScrollAt: 0,
  scroller: null,
  drift: [],
  events: [],
  stats: { resolves: 0, staleDetected: 0, paintsWithoutRange: 0, autoScrolls: 0, ticks: 0 },
};

const listeners = new Set<() => void>();
export function subscribeReadAloud(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function getReadAloudRowId(): string | null {
  return localStorage.getItem("readAloudPin") === "0" ? null : state.rowId;
}
const notify = () => listeners.forEach((listener) => listener());

function observeMode(): ObserveMode {
  const mode = localStorage.getItem("readAloudObserve");
  return mode === "lazy" || mode === "off" ? mode : "mo";
}

const blockHighlight = typeof Highlight === "undefined" ? null : new Highlight();
const wordHighlight = typeof Highlight === "undefined" ? null : new Highlight();

function log(event: string) {
  state.events.push(`${performance.now().toFixed(0)} ${event}`);
}

function isStale(resolved: Resolved | null): boolean {
  if (!resolved) return true;
  if (!resolved.root.isConnected) return true;
  if (
    resolved.root.closest("[data-message-id]")?.getAttribute("data-message-id") !== state.messageId
  )
    return true;
  const i = state.current;
  const range = resolved.wordRanges[i];
  const text = resolved.wordTexts[i];
  return Boolean(range && text !== null && range.toString() !== text);
}

function reResolve(reason: string) {
  if (!state.messageId) return;
  state.resolved = resolve(state.messageId, state.words);
  state.stats.resolves++;
  const r = state.resolved;
  log(
    `resolve(${reason}) ${r ? `blocks=${r.blocks.length} unmatched=${r.unmatched} mismatch=${r.blockCountMismatch}` : "no-root"}`,
  );
  const found = r?.root.closest<HTMLElement>(".messages-timeline-scroll");
  const scroller = found ? found : null;
  if (scroller !== state.scroller) {
    state.scroller?.removeEventListener("wheel", markUserScroll);
    state.scroller?.removeEventListener("touchstart", markUserScroll);
    state.scroller?.removeEventListener("pointerdown", markUserScroll);
    state.scroller?.removeEventListener("keydown", markUserScroll);
    state.scroller = scroller;
    scroller?.addEventListener("wheel", markUserScroll, { passive: true });
    scroller?.addEventListener("touchstart", markUserScroll, { passive: true });
    scroller?.addEventListener("pointerdown", markUserScroll);
    scroller?.addEventListener("keydown", markUserScroll);
  }
}

function markUserScroll() {
  state.userScrollAt = performance.now();
}

function paint(scroll: boolean) {
  if (!blockHighlight || !wordHighlight) return;
  if (isStale(state.resolved)) {
    if (state.resolved) state.stats.staleDetected++;
    if (observeMode() !== "off" || !state.resolved) reResolve("paint");
  }
  blockHighlight.clear();
  wordHighlight.clear();
  const word = state.words[state.current];
  const r = state.resolved;
  if (!word || !r) return;
  const blockRange = r.blockRanges[word.block];
  const wordRange = r.wordRanges[state.current];
  if (blockRange) blockHighlight.add(blockRange);
  if (wordRange) wordHighlight.add(wordRange);
  else state.stats.paintsWithoutRange++;
  if (scroll && wordRange) autoScroll(wordRange);
}

function autoScroll(range: Range) {
  const scroller = state.scroller;
  if (!scroller) return;
  if (localStorage.getItem("readAloudAutoScroll") === "0") return;
  if (performance.now() - state.userScrollAt < 3000) return;
  const rect = range.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  const top = view.top + view.height * 0.2;
  const bottom = view.top + view.height * 0.7;
  if (rect.top >= top && rect.bottom <= bottom) return;
  const delta = rect.top - (view.top + view.height * 0.4);
  state.stats.autoScrolls++;
  log(`autoscroll ${delta.toFixed(0)} from ${scroller.scrollTop.toFixed(0)}`);
  scroller.scrollBy({ top: delta, behavior: "smooth" });
}

function wordIndexAt(t: number): number {
  let index = -1;
  for (let i = 0; i < state.words.length; i++) {
    const word = state.words[i]!;
    if (word.skip) continue;
    if (word.start <= t) index = i;
    else break;
  }
  return index;
}

function tick(cause = "timer") {
  const audio = state.audio;
  if (state.timer !== null) clearTimeout(state.timer);
  state.timer = null;
  if (!audio) return;
  state.stats.ticks++;
  const t = audio.currentTime;
  const last = state.words.at(-1);
  const index = last && t >= last.end ? -1 : wordIndexAt(t);
  if (index !== state.current) {
    state.current = index;
    const word = state.words[index];
    if (word) {
      state.drift.push({
        i: index,
        word: word.text,
        start: word.start,
        currentTime: t,
        drift: t - word.start,
        cause,
      });
    }
    paint(true);
  }
  if (audio.paused) return;
  const next = state.words.slice(index + 1).find((word) => !word.skip);
  const until = next ? next.start : last && t < last.end ? last.end : null;
  if (until === null) return;
  state.timer = setTimeout(() => tick(), Math.max(0, ((until - t) / audio.playbackRate) * 1000));
}

function startObserver() {
  state.observer?.disconnect();
  state.observer = null;
  if (observeMode() !== "mo") return;
  state.observer = new MutationObserver(() => {
    if (state.frame !== null) return;
    // One frame after a burst of mutations; not a continuous loop.
    state.frame = requestAnimationFrame(() => {
      state.frame = null;
      if (!isStale(state.resolved)) return;
      state.stats.staleDetected++;
      reResolve("mutation");
      paint(false);
    });
  });
  state.observer.observe(document.body, { subtree: true, childList: true, characterData: true });
}

export function stopReadAloud() {
  state.audio?.pause();
  if (state.timer !== null) clearTimeout(state.timer);
  state.observer?.disconnect();
  blockHighlight?.clear();
  wordHighlight?.clear();
  state.audio = null;
  state.messageId = null;
  state.rowId = null;
  state.current = -1;
  notify();
}

export async function startReadAloud(input: { messageId: string; rowId: string; clip: string }) {
  stopReadAloud();
  if (blockHighlight && wordHighlight) {
    CSS.highlights.set("read-aloud-block", blockHighlight);
    CSS.highlights.set("read-aloud-word", wordHighlight);
  }
  const alignment: Alignment = await (
    await fetch(`/read-aloud-exp/${input.clip}.alignment.json`)
  ).json();
  const audio = new Audio(`/read-aloud-exp/${input.clip}.mp3`);
  await new Promise((resolveLoad) =>
    audio.addEventListener("loadedmetadata", resolveLoad, { once: true }),
  );
  state.audio = audio;
  state.messageId = input.messageId;
  state.rowId = input.rowId;
  state.words = wordsFromAlignment(alignment, audio.duration);
  state.drift = [];
  state.events = [];
  state.stats = { resolves: 0, staleDetected: 0, paintsWithoutRange: 0, autoScrolls: 0, ticks: 0 };
  state.current = -1;
  reResolve("start");
  const rowId = state.resolved?.root
    .closest("[data-timeline-row-id]")
    ?.getAttribute("data-timeline-row-id");
  if (rowId) state.rowId = rowId;
  startObserver();
  for (const type of ["play", "playing", "seeked", "ratechange"]) {
    audio.addEventListener(type, () => {
      log(type);
      tick(type);
    });
  }
  audio.addEventListener("pause", () => {
    log("pause");
    if (state.timer !== null) clearTimeout(state.timer);
  });
  audio.addEventListener("ended", () => {
    log("ended");
    blockHighlight?.clear();
    wordHighlight?.clear();
    state.rowId = null;
    notify();
  });
  notify();
  await audio.play();
}

function driftSummary() {
  const values = state.drift
    .filter((s) => s.cause === "timer")
    .map((s) => s.drift * 1000)
    .sort((a, b) => a - b);
  const pick = (q: number) => values[Math.min(values.length - 1, Math.floor(q * values.length))];
  return {
    samples: values.length,
    minMs: values[0],
    medianMs: pick(0.5),
    p95Ms: pick(0.95),
    maxMs: values.at(-1),
  };
}

declare global {
  interface Window {
    __readAloudExp?: unknown;
  }
}

if (typeof window !== "undefined") {
  window.__readAloudExp = { state, driftSummary, stop: stopReadAloud };
}
