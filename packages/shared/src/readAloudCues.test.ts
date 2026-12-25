import type { ReadAloudSegment, ReadAloudWord } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildReadAloudCues,
  readAloudWordAt,
  sourceOffsetFromVisible,
  visibleWords,
  type VisiblePiece,
} from "./readAloudCues.ts";

/** Rendered text as text nodes; `|` starts a node after a block boundary. */
const pieces = (...texts: ReadonlyArray<string>): ReadonlyArray<VisiblePiece> =>
  texts.map((text) => ({ text: text.replace(/^\|/, ""), breakBefore: text.startsWith("|") }));

const wordsOf = (spokenText: string): ReadonlyArray<ReadAloudWord> =>
  [...spokenText.matchAll(/\S+/g)].map((match, index) => ({
    spokenStart: match.index,
    spokenEnd: match.index + match[0].length,
    startSeconds: index,
    endSeconds: index + 0.9,
  }));

/** What each spoken word highlights, as the visible text of its span. */
function cueTexts(input: {
  readonly markdown: string;
  readonly block?: { readonly sourceStart: number; readonly sourceEnd: number };
  readonly rendered: ReadonlyArray<VisiblePiece>;
  readonly spokenText: string;
  readonly segments: ReadonlyArray<ReadAloudSegment>;
}) {
  const visible = visibleWords(input.rendered);
  const text = input.rendered.map((piece) => piece.text);
  const show = (first: number, last: number) => {
    const start = visible[first];
    const end = visible[last];
    if (!start || !end) return "?";
    return start.startPiece === end.endPiece
      ? text[start.startPiece]?.slice(start.startOffset, end.endOffset)
      : `${text[start.startPiece]?.slice(start.startOffset)}…${text[end.endPiece]?.slice(0, end.endOffset)}`;
  };
  const whole = { sourceStart: 0, sourceEnd: input.markdown.length };
  const words = wordsOf(input.spokenText);
  const cues = buildReadAloudCues({
    markdown: input.markdown,
    block: input.block ?? whole,
    element: whole,
    visible,
    speech: { spokenText: input.spokenText, words, segments: input.segments },
  });
  return {
    block:
      cues.block === "all" || cues.block === null
        ? cues.block
        : show(cues.block.first, cues.block.last),
    words: words.map((word, index) => {
      const cue = cues.words[index];
      return [
        input.spokenText.slice(word.spokenStart, word.spokenEnd),
        cue ? show(cue.first, cue.last) : null,
      ];
    }),
  };
}

const segment = (
  kind: ReadAloudSegment["kind"],
  markdown: string,
  source: string,
  spokenText: string,
  spoken: string,
): ReadAloudSegment => ({
  kind,
  sourceStart: markdown.indexOf(source),
  sourceEnd: markdown.indexOf(source) + source.length,
  spokenStart: spokenText.indexOf(spoken),
  spokenEnd: spokenText.indexOf(spoken) + spoken.length,
});

describe("visibleWords", () => {
  it("joins text nodes inside a word and splits them at block boundaries", () => {
    expect(
      visibleWords(pieces("Un", "done ", "|cell", "|next 👍")).map((word) => [
        word.norm,
        word.startPiece,
        word.endPiece,
      ]),
    ).toEqual([
      ["undone", 0, 1],
      ["cell", 2, 2],
      ["next", 3, 3],
    ]);
  });
});

describe("buildReadAloudCues", () => {
  it("highlights each verbatim word and skips emoji the voice does not speak", () => {
    const markdown = "Ship **it** now 👍 then rest.";
    const spokenText = "Ship it now 👍 then rest.";
    expect(
      cueTexts({
        markdown,
        rendered: pieces("Ship ", "it", " now 👍 then rest."),
        spokenText,
        segments: [
          segment("verbatim", markdown, "Ship **it** now 👍 then rest.", spokenText, spokenText),
        ],
      }),
    ).toEqual({
      block: "all",
      words: [
        ["Ship", "Ship"],
        ["it", "it"],
        ["now", "now"],
        ["👍", null],
        ["then", "then"],
        ["rest.", "rest."],
      ],
    });
  });

  it("gives no word highlight inside a file link chip and finds the words after it", () => {
    const markdown = "See [the cleaner](src/SpeechCleaner.ts:12) for details.";
    const spokenText = "See the cleaner for details.";
    expect(
      cueTexts({
        markdown,
        rendered: pieces("See ", "SpeechCleaner.ts", " · L12", " for details."),
        spokenText,
        segments: [
          segment(
            "verbatim",
            markdown,
            "See [the cleaner](src/SpeechCleaner.ts:12) for details.",
            spokenText,
            spokenText,
          ),
        ],
      }).words,
    ).toEqual([
      ["See", "See"],
      ["the", null],
      ["cleaner", null],
      ["for", "for"],
      ["details.", "details."],
    ]);
  });

  it("does not claim a later copy of a word that a chip replaced", () => {
    const markdown = "Use [the](a.ts) helper and the docs.";
    const spokenText = "Use the helper and the docs.";
    const words = cueTexts({
      markdown,
      rendered: pieces("Use ", "a.ts", " helper and the docs."),
      spokenText,
      segments: [
        segment(
          "verbatim",
          markdown,
          "Use [the](a.ts) helper and the docs.",
          spokenText,
          spokenText,
        ),
      ],
    }).words;
    expect(words[1]).toEqual(["the", null]);
    expect(words[4]).toEqual(["the", "the"]);
  });

  it("highlights a rewrite's whole source span while any of its words is spoken", () => {
    const markdown = "Open `foo_bar.ts` at c541abc now.";
    const spokenText = "Open foo bar dot ts at hash ending c541 now.";
    expect(
      cueTexts({
        markdown,
        rendered: pieces("Open ", "foo_bar.ts", " at c541abc now."),
        spokenText,
        segments: [
          segment("verbatim", markdown, "Open", spokenText, "Open"),
          segment("rewrite", markdown, "foo_bar.ts", spokenText, "foo bar dot ts"),
          segment("verbatim", markdown, "at", spokenText, "at"),
          segment("rewrite", markdown, "c541abc", spokenText, "hash ending c541"),
          segment("verbatim", markdown, "now.", spokenText, "now."),
        ],
      }).words,
    ).toEqual([
      ["Open", "Open"],
      ["foo", "foo_bar.ts"],
      ["bar", "foo_bar.ts"],
      ["dot", "foo_bar.ts"],
      ["ts", "foo_bar.ts"],
      ["at", "at"],
      ["hash", "c541abc"],
      ["ending", "c541abc"],
      ["c541", "c541abc"],
      ["now.", "now."],
    ]);
  });

  it("gives a summary the block highlight only", () => {
    const markdown = "| A | B |\n| - | - |\n| 1 | 2 |";
    const spokenText = "A is 1 and B is 2.";
    const cues = cueTexts({
      markdown,
      rendered: pieces("|A", "|B", "|1", "|2"),
      spokenText,
      segments: [segment("summary", markdown, markdown, spokenText, spokenText)],
    });
    expect(cues.block).toBe("all");
    expect(cues.words.every(([, cue]) => cue === null)).toBe(true);
  });

  it("limits the block to its own words when the element shows more", () => {
    const sentence = "First part here. ";
    const markdown = `${sentence}Second part here.`;
    const spokenText = "Second part here.";
    expect(
      cueTexts({
        markdown,
        block: { sourceStart: sentence.length, sourceEnd: markdown.length },
        rendered: pieces(markdown),
        spokenText,
        segments: [segment("verbatim", markdown, "Second part here.", spokenText, spokenText)],
      }),
    ).toEqual({
      block: "Second part here.",
      words: [
        ["Second", "Second"],
        ["part", "part"],
        ["here.", "here."],
      ],
    });
  });
});

describe("readAloudWordAt", () => {
  it("finds the last word started", () => {
    const words = wordsOf("a b c");
    expect([-1, 0, 0.5, 1, 2.5, 9].map((time) => readAloudWordAt(words, time))).toEqual([
      -1, 0, 0, 1, 2, 2,
    ]);
  });
});

describe("sourceOffsetFromVisible", () => {
  it("maps a visible word to its markdown offset, past chips", () => {
    const markdown = "Read [this](a.ts) from **here** on.";
    const visible = visibleWords(pieces("Read ", "a.ts", " from ", "here", " on."));
    const offsetAt = (visibleIndex: number) =>
      markdown.slice(
        sourceOffsetFromVisible({
          markdown,
          element: { sourceStart: 0, sourceEnd: markdown.length },
          visible,
          visibleIndex,
        }),
      );
    expect(offsetAt(1)).toBe("from **here** on.");
    expect(offsetAt(3)).toBe("here** on.");
  });
});
