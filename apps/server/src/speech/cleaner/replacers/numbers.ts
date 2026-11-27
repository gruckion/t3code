import * as Effect from "effect/Effect";
import { fromMarkdown } from "mdast-util-from-markdown";
import type { RootContent } from "mdast";
import * as NumberClassifier from "../ai/NumberClassifier.ts";
import { CleanerTimeouts } from "../engine/CleanerTimeouts.ts";
import { defineReplacer } from "../engine/Replacer.ts";
import { MONTH_NAMES, ordinal } from "./monthNames.ts";
import { visibleCandidates } from "./visibleCandidates.ts";

const UNITS = new Map([
  ["ms", ["millisecond", "milliseconds"]],
  ["s", ["second", "seconds"]],
  ["sec", ["second", "seconds"]],
  ["secs", ["second", "seconds"]],
  ["min", ["minute", "minutes"]],
  ["mins", ["minute", "minutes"]],
  ["h", ["hour", "hours"]],
  ["hr", ["hour", "hours"]],
  ["hrs", ["hour", "hours"]],
  ["d", ["day", "days"]],
  ["KB", ["kilobyte", "kilobytes"]],
  ["kB", ["kilobyte", "kilobytes"]],
  ["MB", ["megabyte", "megabytes"]],
  ["GB", ["gigabyte", "gigabytes"]],
  ["TB", ["terabyte", "terabytes"]],
]);
const UNIT = "(?:ms|secs?|s|mins?|hrs?|h|d|kB|KB|MB|GB|TB)";
const CORE = String.raw`\d{4}-\d{2}-\d{2}|\d+(?::\d+)+|v?\d+(?:\.\d+)+|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+`;
const END = String.raw`(?![\p{L}\p{N}_])`;
// Shapes only. Jev decides from the sentence whether `1.2.3` is a version or an address, or
// `3:15` a time or a ratio; the code then writes the reading it picked.
const candidatePattern = new RegExp(
  String.raw`(?<![\p{L}\p{N}_.,:/@#$£€-])(?:${CORE})(?:[  ]?${UNIT}${END}|/${UNIT}${END})?(?![\p{L}\p{N}_]|[.:,]\d)`,
  "gu",
);
const SPLIT = new RegExp(String.raw`^(${CORE})(?:([  ]?)(${UNIT})|/(${UNIT}))?$`, "u");
// A bare whole number already reads well.
const isPlain = (value: string) => /^\d+$/.test(value);

/** Source ranges of inline code, such as `sleep 20 s`, which must stay as typed. */
const codeRanges = (text: string) => {
  const ranges: Array<readonly [number, number]> = [];
  const visit = (nodes: ReadonlyArray<RootContent>) => {
    for (const node of nodes) {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      if (node.type === "inlineCode" && start !== undefined && end !== undefined)
        ranges.push([start, end]);
      else if ("children" in node) visit(node.children);
    }
  };
  visit(fromMarkdown(text).children);
  return ranges;
};

const point = (value: string) => {
  const [whole = value, fraction] = value.split(".");
  return fraction === undefined ? whole : `${whole} point ${fraction.split("").join(" ")}`;
};

const minutes = (value: string) => (value.startsWith("0") ? `oh ${value.slice(1)}` : value);

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const speakDate = (value: string) => {
  const [year, month, day] = value.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) return undefined;
  const monthName = MONTH_NAMES[month - 1];
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (monthName === undefined || daysInMonth === undefined || day < 1 || day > daysInMonth)
    return undefined;
  return `${ordinal(day)} ${monthName} ${year}`;
};

/** The spoken number, or `undefined` to keep the source. */
const speakCore = (core: string, reading: NumberClassifier.NumberReading) => {
  const parts = core.split(":");
  switch (reading) {
    case "amount":
      return /:|-\d/.test(core) ? undefined : point(core.replace(/,/g, ""));
    case "version": {
      const dotted = core.split(".");
      if (dotted.length < 2 || /[,:-]/.test(core)) return undefined;
      return dotted.join(dotted.length === 2 ? " point " : " dot ");
    }
    case "clock-time": {
      const [hour, minute] = parts.map(Number);
      if (parts.length !== 2 || hour === undefined || minute === undefined) return undefined;
      if (hour > 23 || minute > 59 || parts[1]?.length !== 2) return undefined;
      return minute === 0 ? `${hour} o'clock` : `${hour} ${minutes(parts[1])}`;
    }
    case "duration": {
      const units = parts.length === 3 ? ["hour", "minute", "second"] : ["minute", "second"];
      const values = parts.map(Number);
      if (parts.length !== units.length || values.some((n) => !Number.isInteger(n)))
        return undefined;
      return values
        .map((n, index) => plural(n, units[index] ?? "", `${units[index]}s`))
        .filter((_text, index) => values[index] !== 0 || index === values.length - 1)
        .join(" ");
    }
    case "ratio":
      return parts.length === 2 && parts.every((part) => /^\d+$/.test(part))
        ? parts.join(" to ")
        : undefined;
    case "date":
      return /^\d{4}-\d{2}-\d{2}$/.test(core) ? speakDate(core) : undefined;
    case "address":
    case "leave":
      return undefined;
  }
};

const speak = (value: string, reading: NumberClassifier.NumberReading) => {
  const split = SPLIT.exec(value);
  const core = split?.[1];
  if (split === null || core === undefined) return undefined;
  const spoken = speakCore(core, reading);
  if (spoken === undefined) return undefined;
  const unit = split[3] ?? split[4];
  const names = unit === undefined ? undefined : UNITS.get(unit);
  if (names === undefined) return spoken;
  if (split[4] !== undefined) return `${spoken} per ${names[0]}`;
  return `${spoken} ${core === "1" ? names[0] : names[1]}`;
};

export const numbers = defineReplacer({
  id: "numbers",
  description: "Use context to read decimals, versions, times, ratios, dates and units aloud",
  matches: (text) => /\d[.,:\-]\d|\d[  ]?\p{L}|\d\/\p{L}/u.test(text),
  replace: Effect.fn("numbers.replace")(function* (text: string) {
    const code = codeRanges(text);
    const candidates = visibleCandidates(text, candidatePattern).filter(
      ({ value, start }) =>
        !isPlain(value) && !code.some(([from, to]) => start >= from && start < to),
    );
    if (!candidates.length) return text;
    const timeouts = yield* CleanerTimeouts;
    const classifier = yield* NumberClassifier.NumberClassifier;
    const readings = yield* classifier
      .classify(candidates.map(({ value, context }) => ({ value, context })))
      .pipe(
        Effect.timeout(timeouts.classifierMs),
        Effect.orElseSucceed(() => candidates.map((): NumberClassifier.NumberReading => "leave")),
      );
    let output = "";
    let cursor = 0;
    let lastSpokenEnd = -1;
    for (const [index, candidate] of candidates.entries()) {
      const reading = readings[index];
      const spoken = reading === undefined ? undefined : speak(candidate.value, reading);
      if (spoken === undefined) continue;
      const between = text.slice(cursor, candidate.start);
      // `11:00–12:00` is a range once both ends are read as numbers.
      const range = cursor === lastSpokenEnd && /^[  ]*[–—][  ]*$/.test(between);
      output += (range ? " to " : between) + spoken;
      cursor = candidate.end;
      lastSpokenEnd = candidate.end;
    }
    return output + text.slice(cursor);
  }),
});
