import type { ReadAloudBlockKind } from "@t3tools/contracts";
import type { PhrasingContent, RootContent, TableRow } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

/** Offsets are UTF-16 indexes into the source markdown, the same space as react-markdown's `node.position`. */
export interface SpeechBlock {
  readonly kind: ReadAloudBlockKind;
  readonly sourceStart: number;
  readonly sourceEnd: number;
}

// ChatMarkdown parses with remark-parse + remark-gfm, so these offsets line up with its DOM.
const parser = unified().use(remarkParse).use(remarkGfm);

/** Long prose is split into blocks at sentence ends, so a block stays a readable unit. */
const MAX_PROSE_BLOCK_CHARS = 2_500;
const SPEECH_BREAK = /[.!?]["')\]]*\s+|\n+/g;

type Container = "root" | "listItem" | "blockquote";

/** Leaf blocks in reading order: paragraphs (including those in list items and quotes), headings, tables, code and HTML. */
export function splitSpeechBlocks(markdown: string): ReadonlyArray<SpeechBlock> {
  const blocks: SpeechBlock[] = [];
  const push = (kind: ReadAloudBlockKind, node: RootContent) => {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) return;
    if (plainSpeech(markdown.slice(start, end)) === "") return;
    if (
      kind === "table" ||
      kind === "code" ||
      kind === "html" ||
      end - start <= MAX_PROSE_BLOCK_CHARS
    ) {
      blocks.push({ kind, sourceStart: start, sourceEnd: end });
      return;
    }
    for (const [chunkStart, chunkEnd] of splitAtSentenceEnds(
      markdown.slice(start, end),
      MAX_PROSE_BLOCK_CHARS,
    )) {
      blocks.push({ kind, sourceStart: start + chunkStart, sourceEnd: start + chunkEnd });
    }
  };
  const visit = (nodes: ReadonlyArray<RootContent>, container: Container) => {
    for (const node of nodes) {
      switch (node.type) {
        case "paragraph":
          push(container === "root" ? "paragraph" : container, node);
          break;
        case "heading":
        case "table":
        case "code":
        case "html":
          push(node.type, node);
          break;
        case "blockquote":
          visit(node.children, "blockquote");
          break;
        case "list":
          visit(node.children, container);
          break;
        case "listItem":
          visit(node.children, "listItem");
          break;
        case "footnoteDefinition":
          visit(node.children, container);
          break;
        default:
          break;
      }
    }
  };
  visit(parser.parse(markdown).children, "root");
  return blocks;
}

/**
 * Ranges of `text` of at most `maxChars`, cut after sentence ends or line breaks. A sentence longer
 * than `maxChars` stays whole. Ranges cover the text in order; each drops its trailing whitespace.
 */
export function splitAtSentenceEnds(
  text: string,
  maxChars: number,
): ReadonlyArray<readonly [number, number]> {
  const breaks = [...text.matchAll(SPEECH_BREAK)]
    .map((match) => match.index + match[0].length)
    .filter((index) => index < text.length);
  breaks.push(text.length);
  const ranges: Array<readonly [number, number]> = [];
  let start = 0;
  let last = 0;
  for (const next of breaks) {
    if (next - start > maxChars && last > start) {
      ranges.push([start, text.slice(0, last).trimEnd().length]);
      start = last;
    }
    last = next;
  }
  ranges.push([start, text.length]);
  return ranges;
}

/**
 * Markdown to the words a listener should hear: syntax, link destinations and HTML tags go;
 * code is kept as written. Table rows become one sentence each.
 */
export function plainSpeech(markdown: string): string {
  return blocksText(parser.parse(markdown).children)
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function blocksText(nodes: ReadonlyArray<RootContent>): string {
  return nodes
    .map(blockText)
    .filter((text) => text.trim() !== "")
    .join("\n\n");
}

function blockText(node: RootContent): string {
  switch (node.type) {
    case "paragraph":
    case "heading":
      return inlineText(node.children);
    case "blockquote":
    case "listItem":
    case "footnoteDefinition":
      return blocksText(node.children);
    case "list":
      return node.children.map(blockText).join("\n");
    case "code":
      return node.value;
    case "html":
      return stripTags(node.value);
    case "table":
      return node.children.map(rowText).join("\n");
    default:
      return "";
  }
}

function rowText(row: TableRow): string {
  const cells = row.children.map((cell) => inlineText(cell.children).trim()).filter(Boolean);
  if (cells.length === 0) return "";
  const sentence = cells.join(", ");
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}

function inlineText(nodes: ReadonlyArray<PhrasingContent>): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case "text":
        case "inlineCode":
          return node.value;
        case "emphasis":
        case "strong":
        case "delete":
        case "link":
        case "linkReference":
          return inlineText(node.children);
        case "image":
        case "imageReference":
          return node.alt ? node.alt : "";
        case "break":
          return "\n";
        case "html":
          return stripTags(node.value);
        default:
          return "";
      }
    })
    .join("");
}

/** A word as matching compares it; offsets index the text it came from. */
export interface SpeechWord {
  readonly norm: string;
  readonly start: number;
  readonly end: number;
}

/** Letters and digits only, lower case, so case, punctuation and markup never decide a match. */
export function normalizeSpeechWord(word: string): string {
  return word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/** The whitespace-separated words of plain text that have a letter or digit. */
export function spokenWords(text: string): ReadonlyArray<SpeechWord> {
  const words: SpeechWord[] = [];
  for (const match of text.matchAll(/\S+/g)) {
    const norm = normalizeSpeechWord(match[0]);
    if (norm !== "") words.push({ norm, start: match.index, end: match.index + match[0].length });
  }
  return words;
}

/**
 * The words `plainSpeech` speaks for `markdown`, with offsets into `markdown`. Like rendered text,
 * a word split by inline markup (`foo**bar**`) is one word.
 */
export function speechWords(markdown: string): ReadonlyArray<SpeechWord> {
  const words: SpeechWord[] = [];
  // The last word of an inline node continues into the next node unless whitespace ends it.
  let open: SpeechWord | null = null;
  const close = () => {
    if (open !== null && open.norm !== "") words.push(open);
    open = null;
  };
  const leaf = (value: string, node: RootContent | PhrasingContent) => {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) return;
    const index = markdown.slice(start, end).indexOf(value);
    // Escapes and entities make the value differ from its source; find each word instead.
    const base = value === "" || index === -1 ? null : start + index;
    let cursor = start;
    for (const match of value.matchAll(/\s+|\S+/g)) {
      const text = match[0];
      if (/^\s/.test(text)) {
        close();
        continue;
      }
      let wordStart = start;
      let wordEnd = end;
      if (base !== null) {
        wordStart = base + match.index;
        wordEnd = wordStart + text.length;
      } else {
        const at = markdown.indexOf(text, cursor);
        if (at !== -1 && at + text.length <= end) {
          wordStart = at;
          wordEnd = at + text.length;
          cursor = wordEnd;
        }
      }
      const norm = normalizeSpeechWord(text);
      if (open !== null && match.index === 0) {
        open = { norm: open.norm + norm, start: open.start, end: wordEnd };
      } else {
        close();
        open = { norm, start: wordStart, end: wordEnd };
      }
    }
  };
  const inline = (nodes: ReadonlyArray<PhrasingContent>) => {
    for (const node of nodes) {
      switch (node.type) {
        case "text":
        case "inlineCode":
          leaf(node.value, node);
          break;
        case "emphasis":
        case "strong":
        case "delete":
        case "link":
        case "linkReference":
          inline(node.children);
          break;
        case "image":
        case "imageReference":
          if (node.alt) leaf(node.alt, node);
          break;
        case "break":
          close();
          break;
        case "html":
          leaf(stripTags(node.value), node);
          break;
        default:
          break;
      }
    }
  };
  const blocks = (nodes: ReadonlyArray<RootContent>) => {
    for (const node of nodes) {
      switch (node.type) {
        case "paragraph":
        case "heading":
          inline(node.children);
          break;
        case "blockquote":
        case "listItem":
        case "footnoteDefinition":
        case "list":
          blocks(node.children);
          break;
        case "code":
          leaf(node.value, node);
          break;
        case "html":
          leaf(stripTags(node.value), node);
          break;
        case "table":
          for (const row of node.children) {
            for (const cell of row.children) {
              inline(cell.children);
              close();
            }
          }
          break;
        default:
          break;
      }
      close();
    }
  };
  blocks(parser.parse(markdown).children);
  return words;
}

function stripTags(html: string): string {
  return html.replace(/<!--[\s\S]*?(?:-->|$)/g, "").replace(/<[^>]*>/g, "");
}
