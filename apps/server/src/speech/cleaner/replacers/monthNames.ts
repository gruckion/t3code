import * as Effect from "effect/Effect";
import { fromMarkdown } from "mdast-util-from-markdown";
import type { RootContent } from "mdast";
import { defineReplacer } from "../engine/Replacer.ts";

const FULL = new Map([
  ["Jan", "January"],
  ["Feb", "February"],
  ["Mar", "March"],
  ["Apr", "April"],
  ["Jun", "June"],
  ["Jul", "July"],
  ["Aug", "August"],
  ["Sep", "September"],
  ["Sept", "September"],
  ["Oct", "October"],
  ["Nov", "November"],
  ["Dec", "December"],
]);

const MONTH = "(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)";
const DAY = String.raw`\d{1,2}(?:st|nd|rd|th)?`;
// `Mar` and `Dec` are also words and names, so expand only next to a day or a year:
// `11 Nov`, `Nov 11`, `Nov. 11th`, `Sep 2026`. A full stop goes only when a number follows,
// because in `on 11 Nov.` it ends the sentence.
const DATE = new RegExp(
  String.raw`(?<=(?<![\p{L}\p{N}_.:/-])${DAY}[  ])${MONTH}(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_.-])${MONTH}(\.)?(?=[  ]\d)`,
  "gu",
);

const expand = (text: string) =>
  text.replace(
    DATE,
    (match: string, after: string | undefined, before: string | undefined) =>
      FULL.get(after ?? before ?? "") ?? match,
  );

export const monthNames = defineReplacer({
  id: "month-names",
  description: "Read abbreviated month names in dates as the full month",
  matches: (text) => new RegExp(MONTH, "u").test(text),
  replace: (text) =>
    Effect.sync(() => {
      let output = "";
      let cursor = 0;
      function visit(nodes: ReadonlyArray<RootContent>) {
        for (const node of nodes) {
          const start = node.position?.start.offset;
          const end = node.position?.end.offset;
          if (start === undefined || end === undefined) continue;
          if (node.type === "text") {
            output += text.slice(cursor, start) + expand(text.slice(start, end));
            cursor = end;
          } else if ("children" in node) visit(node.children);
        }
      }
      visit(fromMarkdown(text).children);
      return output + text.slice(cursor);
    }),
});
