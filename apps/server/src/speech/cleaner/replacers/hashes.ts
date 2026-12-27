import * as Effect from "effect/Effect";
import { visibleCandidates } from "./visibleCandidates.ts";
import * as HashClassifier from "../ai/HashClassifier.ts";
import { CleanerTimeouts } from "../engine/CleanerTimeouts.ts";
import { defineReplacer } from "../engine/Replacer.ts";

// Exclude parts of identifiers, filenames, URL paths, colors and signed values.
const candidatePattern =
  /(?<![\p{L}\p{N}_/@#.-])[a-f\d]{7,64}(?![\p{L}\p{N}_/-]|\.[\p{L}\p{N}])/giu;
// "commit 247018c7da" names a hash outright, so Jev is not asked.
const NAMED = /\b(?:commit|hash|sha|revision|checksum)[\s:`*_]*$/iu;
// Hex with two digits and two letters, such as c7c4b90b23, is a hash too: no word or number looks
// like that. Jev is asked only about all-letter or all-digit runs, such as "deadbeef" or 12345678.
const MIXED = /^(?=(?:[^\d]*\d){2})(?=(?:[^a-f]*[a-f]){2})/iu;

/** The last four characters one by one, such as "7 C D A", so a voice does not read "da" as a word. */
export const spokenEnding = (value: string) => value.slice(-4).toUpperCase().split("").join(" ");

export const hashes = defineReplacer({
  id: "hashes",
  description: "Use context to recognise hashes and speak only their last four characters",
  matches: (text) => /[a-f\d]{7,64}/i.test(text),
  replace: Effect.fn("hashes.replace")(function* (text: string) {
    const candidates = visibleCandidates(text, candidatePattern);
    if (!candidates.length) return text;
    const unnamed = candidates.filter(
      ({ start, value }) =>
        !MIXED.test(value) && !NAMED.test(text.slice(Math.max(0, start - 40), start)),
    );
    const timeouts = yield* CleanerTimeouts;
    const classifier = yield* HashClassifier.HashClassifier;
    const decisions = unnamed.length
      ? yield* classifier.classify(unnamed.map(({ value, context }) => ({ value, context }))).pipe(
          Effect.timeout(timeouts.classifierMs),
          Effect.orElseSucceed(() => unnamed.map(() => false)),
        )
      : [];
    let output = "";
    let cursor = 0;
    for (const candidate of candidates) {
      const asked = unnamed.indexOf(candidate);
      if (asked !== -1 && decisions[asked] !== true) continue;
      output +=
        text.slice(cursor, candidate.start) + `hash ending ${spokenEnding(candidate.value)}`;
      cursor = candidate.end;
    }
    return output + text.slice(cursor);
  }),
});

// 32 or more hex characters, such as an MD5 or SHA-256 cache name, even inside a path or before
// an extension. Nothing else is that long, so Jev is not asked.
const LONG = /(?<![\p{L}\p{N}_])(?=[a-f\d]*\d)(?=[a-f\d]*[a-f])[a-f\d]{32,}(?![\p{L}\p{N}_])/giu;

export const longHashes = defineReplacer({
  id: "long-hashes",
  description: "Speak only the last four characters of a hash of 32 or more characters",
  matches: (text) => /[a-f\d]{32}/i.test(text),
  replace: (text) =>
    Effect.sync(() => {
      let output = "";
      let cursor = 0;
      for (const { start, end, value } of visibleCandidates(text, LONG)) {
        output += text.slice(cursor, start) + `hash ending ${spokenEnding(value)}`;
        cursor = end;
      }
      return output + text.slice(cursor);
    }),
});
