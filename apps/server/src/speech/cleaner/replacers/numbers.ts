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
  ["KiB", ["kilobyte", "kilobytes"]],
  ["MiB", ["megabyte", "megabytes"]],
  ["GiB", ["gigabyte", "gigabytes"]],
  ["TiB", ["terabyte", "terabytes"]],
]);
const UNIT = "(?:ms|secs?|s|mins?|hrs?|h|d|kB|KB|MB|GB|TB|KiB|MiB|GiB|TiB)";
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

const CURRENCIES = new Map<string, readonly [readonly [string, string], readonly [string, string]]>(
  [
    [
      "$",
      [
        ["dollar", "dollars"],
        ["cent", "cents"],
      ],
    ],
    [
      "£",
      [
        ["pound", "pounds"],
        ["penny", "pence"],
      ],
    ],
    [
      "€",
      [
        ["euro", "euros"],
        ["cent", "cents"],
      ],
    ],
  ],
);
const MONEY_SCALES = new Map([
  ["K", "thousand"],
  ["k", "thousand"],
  ["M", "million"],
  ["m", "million"],
  ["B", "billion"],
  ["bn", "billion"],
  ["T", "trillion"],
  ["tn", "trillion"],
]);
const MONEY_TIERS: ReadonlyArray<readonly [number, string]> = [
  [1e12, "trillion"],
  [1e9, "billion"],
  [1e6, "million"],
  [1e3, "thousand"],
];
// `$3.24`, `£1,200`, `€0.014`, `$1.13M` or `$2 million`, not inside a word or a longer number.
const moneyPattern =
  /(?<![\p{L}\p{N}_$£€-])(-?)([$£€])(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?:(K|k|M|m|B|bn|T|tn)|[  ](thousand|million|billion|trillion))?(?![\p{L}\p{N}_]|[.,]\d)/gu;

const count = (value: string, [one, many]: readonly [string, string]) =>
  `${value} ${value === "1" ? one : many}`;

/**
 * `$3.24` as 3 dollars and 24 cents; a fraction finer than cents as a decimal, such as 1 point 4 cents.
 * From a thousand up, 3 significant figures and a scale word: `$230,731.53` is about 231 thousand dollars.
 */
const speakMoney = (
  symbol: string,
  whole: string,
  fraction: string | undefined,
  scale: string | undefined,
) => {
  const names = CURRENCIES.get(symbol);
  if (names === undefined) return undefined;
  const [major, minor] = names;
  const units = whole.replace(/,/g, "").replace(/^0+(?=\d)/, "");
  // `$1.13M` is 1 point 1 3 million dollars, never 1 dollar and 13 cents.
  if (scale !== undefined)
    return `${point(fraction === undefined ? units : `${units}.${fraction}`)} ${scale} ${major[1]}`;
  const amount = Number(fraction === undefined ? units : `${units}.${fraction}`);
  if (amount >= 1000) {
    const step = 10 ** (Math.floor(Math.log10(amount)) - 2);
    const rounded = Math.round(amount / step) * step;
    const tier = MONEY_TIERS.find(([size]) => rounded >= size);
    if (tier !== undefined) {
      const spoken = `${point(String(rounded / tier[0]))} ${tier[1]} ${major[1]}`;
      return rounded === amount ? spoken : `about ${spoken}`;
    }
  }
  if (fraction === undefined) return count(units, major);
  if (fraction.length === 2) {
    const cents = String(Number(fraction));
    if (units === "0") return count(cents, minor);
    if (cents === "0") return count(units, major);
    return `${count(units, major)} and ${count(cents, minor)}`;
  }
  if (units === "0" && fraction.length > 2)
    return `${point(`${fraction.slice(0, 2).replace(/^0(?=\d)/, "")}.${fraction.slice(2)}`)} ${minor[1]}`;
  return `${point(`${units}.${fraction}`)} ${major[1]}`;
};

/** Reads amounts of money without Jev: the currency symbol already says what the number is. */
const speakMoneyIn = (text: string) => {
  const code = codeRanges(text);
  return text.replace(
    moneyPattern,
    (
      match: string,
      minus: string,
      symbol: string,
      whole: string,
      fraction: string | undefined,
      suffix: string | undefined,
      word: string | undefined,
      offset: number,
    ) => {
      if (code.some(([from, to]) => offset >= from && offset < to)) return match;
      const scale = suffix === undefined ? word : MONEY_SCALES.get(suffix);
      const spoken = speakMoney(symbol, whole, fraction, scale);
      return spoken === undefined ? match : `${minus ? "minus " : ""}${spoken}`;
    },
  );
};

// `0.1.14-nightly.20261202.5611`: a release version, a channel, a YYYYMMDD build date and a build number.
const releasePattern =
  /(?<![\p{L}\p{N}_./-])v?(\d+(?:\.\d+)+)-(\p{L}+)\.(\d{4})(\d{2})(\d{2})(?:\.(\d+))?(?![\p{L}\p{N}_]|\.\d)/gu;

/** Reads dated release versions without Jev, since the date is a number a voice reads as millions. */
const speakReleasesIn = (text: string) => {
  const code = codeRanges(text);
  return text.replace(
    releasePattern,
    (
      match: string,
      version: string,
      channel: string,
      year: string,
      month: string,
      day: string,
      build: string | undefined,
      offset: number,
    ) => {
      if (code.some(([from, to]) => offset >= from && offset < to)) return match;
      const date = speakDate(`${year}-${month}-${day}`);
      if (date === undefined) return match;
      const spoken = `${version.split(".").join(" dot ")} ${channel}, ${date}`;
      return build === undefined ? spoken : `${spoken}, build ${build}`;
    },
  );
};

// `## 6. Comparisons`: a voice reads the bare "6." oddly, so the heading says "Number 6,".
const numberedHeading = /^(#{1,6}[ \t]+)(\d+)\.[ \t]+/gmu;
// `130,348`: a voice pauses at the comma, so the digits are read as one number.
const groupedNumber = /(?<![\p{L}\p{N}_.,$£€-])\d{1,3}(?:,\d{3})+(?![\p{N}_]|,\d)/gu;

const SCALES = ["", "thousand", "million", "billion", "trillion"];

/** `130,348` as "130 thousand 348", since a voice splits a long run of digits oddly. */
const speakGroups = (value: string) => {
  const groups = value.split(",");
  if (groups.length > SCALES.length) return value.replace(/,/g, "");
  return groups
    .map((group, index) => {
      const count = Number(group);
      const scale = SCALES[groups.length - 1 - index];
      return count === 0 ? "" : scale ? `${count} ${scale}` : String(count);
    })
    .filter((part) => part !== "")
    .join(" ");
};

/** Headings and grouped numbers need no context, so Jev is not asked about them. */
const speakPlainNumbers = (source: string) => {
  // The heading pass changes lengths, so each pass finds the code ranges in its own input.
  const headingCode = codeRanges(source);
  const headed = source.replace(
    numberedHeading,
    (match: string, hashes: string, value: string, offset: number) =>
      headingCode.some(([from, to]) => offset >= from && offset < to)
        ? match
        : `${hashes}Number ${value}, `,
  );
  const code = codeRanges(headed);
  return headed.replace(groupedNumber, (match: string, offset: number) =>
    code.some(([from, to]) => offset >= from && offset < to) ? match : speakGroups(match),
  );
};

export const numbers = defineReplacer({
  id: "numbers",
  description:
    "Use context to read decimals, versions, times, ratios, dates, money and units aloud",
  matches: (text) => /\d[.,:\-]\d|\d[  ]?\p{L}|\d\/\p{L}|[$£€]\d/u.test(text),
  replace: Effect.fn("numbers.replace")(function* (source: string) {
    const text = speakPlainNumbers(speakMoneyIn(speakReleasesIn(source)));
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
