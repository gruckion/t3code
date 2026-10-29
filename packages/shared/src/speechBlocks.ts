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

/** Long prose is split at sentence ends so each request stays well under provider limits. */
const MAX_PROSE_BLOCK_CHARS = 2_500;
const SENTENCE_END = /[.!?]["')\]]*\s+/g;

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
    for (const [chunkStart, chunkEnd] of splitAtSentences(markdown, start, end)) {
      blocks.push({ kind, sourceStart: chunkStart, sourceEnd: chunkEnd });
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

function splitAtSentences(
  markdown: string,
  start: number,
  end: number,
): ReadonlyArray<readonly [number, number]> {
  const text = markdown.slice(start, end);
  const chunks: Array<readonly [number, number]> = [];
  let chunkStart = 0;
  let lastBreak = 0;
  for (const match of text.matchAll(SENTENCE_END)) {
    const sentenceEnd = match.index + match[0].length;
    if (sentenceEnd - chunkStart > MAX_PROSE_BLOCK_CHARS && lastBreak > chunkStart) {
      chunks.push([start + chunkStart, start + text.slice(0, lastBreak).trimEnd().length]);
      chunkStart = lastBreak;
    }
    lastBreak = sentenceEnd;
  }
  chunks.push([start + chunkStart, end]);
  return chunks;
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

function stripTags(html: string): string {
  return html.replace(/<!--[\s\S]*?(?:-->|$)/g, "").replace(/<[^>]*>/g, "");
}
