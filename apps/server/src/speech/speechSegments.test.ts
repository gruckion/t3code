import { describe, expect, it } from "@effect/vitest";

import { buildSpeechSegments } from "./speechSegments.ts";

const PREFIX = "Intro.\n\n";

/** Segments as [kind, source slice, spoken slice], with the block placed after a prefix. */
const segments = (source: string, spokenText: string, narrated: ReadonlyArray<string> = []) => {
  const markdown = `${PREFIX}${source}`;
  return buildSpeechSegments({ source, sourceStart: PREFIX.length, spokenText, narrated }).map(
    (segment) => [
      segment.kind,
      markdown.slice(segment.sourceStart, segment.sourceEnd),
      spokenText.slice(segment.spokenStart, segment.spokenEnd),
    ],
  );
};

describe("buildSpeechSegments", () => {
  it.each([
    [
      "plain speech is one verbatim run",
      "Hello **there**, `x`.",
      "Hello there, x.",
      [],
      [["verbatim", "Hello **there**, `x`.", "Hello there, x."]],
    ],
    [
      "a rewritten path is one span between verbatim words",
      "Edit `foo_bar.ts` now.",
      "Edit foo bar dot ts now.",
      [],
      [
        ["verbatim", "Edit", "Edit"],
        ["rewrite", "foo_bar.ts", "foo bar dot ts"],
        ["verbatim", "now.", "now."],
      ],
    ],
    [
      "a spoken comparison stays between its operands",
      "Passes when x > 3 today.",
      "Passes when x is greater than 3 today.",
      [],
      [
        ["verbatim", "Passes when", "Passes when"],
        ["rewrite", "x", "x is greater than"],
        ["verbatim", "3 today.", "3 today."],
      ],
    ],
    [
      "inserted words join the word before them",
      "Total 60, then more.",
      "Total is 60, and then more.",
      [],
      [
        ["rewrite", "Total", "Total is"],
        ["rewrite", "60,", "60, and"],
        ["verbatim", "then more.", "then more."],
      ],
    ],
    [
      "words inserted at the start join the first word",
      "Done.",
      "Okay, done.",
      [],
      [["rewrite", "Done.", "Okay, done."]],
    ],
    [
      "an unspoken word splits the verbatim run",
      "Remove this word.",
      "Remove word.",
      [],
      [
        ["verbatim", "Remove", "Remove"],
        ["verbatim", "word.", "word."],
      ],
    ],
    [
      "a narrated code block is a summary",
      "```ts\nconst total = sum(items);\n```",
      "This adds up the items.",
      ["code-blocks"],
      [["summary", "```ts\nconst total = sum(items);\n```", "This adds up the items."]],
    ],
    [
      "a code block read as written stays verbatim",
      "```ts\nconst total = 1;\n```",
      "const total = 1;",
      [],
      [["verbatim", "const total = 1;", "const total = 1;"]],
    ],
    [
      "a narrated table is a summary",
      "| A | B |\n| - | - |\n| 1 | 2 |",
      "A is 1 and B is 2.",
      ["markdown-tables"],
      [["summary", "| A | B |\n| - | - |\n| 1 | 2 |", "A is 1 and B is 2."]],
    ],
  ])("%s", (_name, source, spoken, narrated, expected) => {
    expect(segments(source, spoken, narrated)).toEqual(expected);
  });

  it("maps nothing when nothing is spoken and summarises speech with no source words", () => {
    expect(segments("Text.", "")).toEqual([]);
    expect(segments("<!-- note -->", "A hidden note.")).toEqual([
      ["summary", "<!-- note -->", "A hidden note."],
    ]);
  });
});
