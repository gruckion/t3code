import * as Effect from "effect/Effect";
import type { RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { defineReplacer } from "../engine/Replacer.ts";

const WORDS: ReadonlyArray<readonly [string, string]> = [
  ["→⟶➜➔➡⇒⟹↦", "to"],
  ["←⟵⬅⇐⟸", "from"],
  ["↔⟷⇔⟺", "and"],
  ["↑", "up"],
  ["↓", "down"],
];
const WORD = new Map(WORDS.flatMap(([arrows, word]) => Array.from(arrows, (a) => [a, word])));
const ASCII = new Map([
  ["->", "to"],
  ["-->", "to"],
  ["=>", "to"],
  ["==>", "to"],
  ["<-", "from"],
  ["<--", "from"],
  ["<->", "and"],
  ["<=>", "and"],
]);
// After ⌘, ⌥, ⇧ or ⌃ an arrow is a key, which the shared reader names.
const UNICODE = new RegExp(`(?<![⌘⌥⇧⌃])[ \\t]*([${[...WORD.keys()].join("")}])[ \\t]*`, "gu");
// ASCII arrows only between spaces, so `a->b` and `x<-1` stay as typed.
const SPACED = /(?<=[ \t])(<->|<=>|-->|<--|==>|->|<-|=>)(?=[ \t])/g;

const speakArrows = (text: string) =>
  text
    .replace(UNICODE, (match: string, arrow: string, offset: number, whole: string) => {
      // "speed ↓." reads "speed down.", with no space before the full stop.
      const next = whole.charAt(offset + match.length);
      return ` ${WORD.get(arrow) ?? arrow}${/^[.,;:!?)]?$/.test(next) ? "" : " "}`;
    })
    .replace(SPACED, (arrow) => ASCII.get(arrow) ?? arrow)
    .replace(/^ +/, "");

// `base..HEAD` and `main...feature`, as git writes a range of commits.
const RANGE = /^<?(\p{L}[\p{L}\p{N}_~^/.-]*?)>?\.{2,3}<?(\p{L}[\p{L}\p{N}_~^/.-]*?)>?$/u;

/** Read arrows in prose, and commit ranges in inline code, as words. */
export const arrows = defineReplacer({
  id: "arrows",
  description: "Read arrows such as → and -> and ranges such as main..HEAD as words",
  matches: (text) => /[→⟶➜➔➡⇒⟹↦←⟵⬅⇐⟸↔⟷⇔⟺↑↓]|[-=]>|<[-=]|\.\./u.test(text),
  replace: (text) =>
    Effect.sync(() => {
      let output = "";
      let cursor = 0;
      function visit(nodes: ReadonlyArray<RootContent>) {
        for (const node of nodes) {
          const start = node.position?.start.offset;
          const end = node.position?.end.offset;
          if (start === undefined || end === undefined) continue;
          let replacement: string | undefined;
          if (node.type === "text") {
            // Keep the spaces at the node's edges, such as the one before `**bold**`.
            const source = text.slice(start, end);
            const body = source.trim();
            const lead = source.length - source.trimStart().length;
            replacement =
              source.slice(0, lead) + speakArrows(body) + source.slice(lead + body.length);
          } else if (node.type === "inlineCode") {
            const range = RANGE.exec(node.value);
            if (range) replacement = `${range[1]} to ${range[2]}`;
          } else if ("children" in node) visit(node.children);
          if (replacement !== undefined) {
            output += text.slice(cursor, start) + replacement;
            cursor = end;
          }
        }
      }
      visit(fromMarkdown(text).children);
      return output + text.slice(cursor);
    }),
});
