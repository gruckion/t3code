import * as Effect from "effect/Effect";
import { fromMarkdown } from "mdast-util-from-markdown";
import type { RootContent } from "mdast";
import { defineReplacer } from "../engine/Replacer.ts";

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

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

/** 1st, 2nd, 3rd, 4th, 11th, 21st. */
export const ordinal = (day: number) => {
  const teen = day % 100 >= 11 && day % 100 <= 13;
  const suffix = teen ? "th" : (["th", "st", "nd", "rd"][day % 10] ?? "th");
  return `${day}${suffix}`;
};

const MONTH = "(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)";
const DAY = String.raw`(\d{1,2})(?:st|nd|rd|th)?`;
const BEFORE = String.raw`(?<![\p{L}\p{N}_.:/-])`;
const AFTER = String.raw`(?![\p{L}\p{N}_])`;
// `Mar` and `Dec` are also words and names, so expand only next to a day or a year:
// `11 Nov`, `1–4 Jan`, `Nov 11`, `Nov. 11th`, `Sep 2026`. A full stop goes only when a number
// follows, because in `on 11 Nov.` it ends the sentence.
const DAY_FIRST = new RegExp(String.raw`${BEFORE}(?:${DAY}[–-])?${DAY}[  ]${MONTH}${AFTER}`, "gu");
const MONTH_FIRST = new RegExp(
  String.raw`(?<![\p{L}\p{N}_.-])${MONTH}\.?[  ](\d{1,4})(?:st|nd|rd|th)?${AFTER}`,
  "gu",
);

const day = (value: string) => {
  const number = Number(value);
  return number >= 1 && number <= 31 ? ordinal(number) : undefined;
};

const expand = (text: string) =>
  text
    .replace(DAY_FIRST, (match: string, from: string | undefined, to: string, month: string) => {
      const name = FULL.get(month);
      const last = day(to);
      const first = from === undefined ? undefined : day(from);
      if (name === undefined || last === undefined || (from !== undefined && !first)) return match;
      return `${first === undefined ? "" : `${first} to `}${last} ${name}`;
    })
    .replace(MONTH_FIRST, (match: string, month: string, number: string) => {
      const name = FULL.get(month);
      if (name === undefined) return match;
      if (number.length === 4) return `${name} ${number}`;
      const spoken = number.length <= 2 ? day(number) : undefined;
      return spoken === undefined ? match : `${name} ${spoken}`;
    });

export const monthNames = defineReplacer({
  id: "month-names",
  description: "Read abbreviated month names in dates as the full month, with ordinal days",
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
