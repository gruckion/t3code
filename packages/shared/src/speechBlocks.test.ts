import { describe, expect, it } from "vite-plus/test";

import {
  plainSpeech,
  speechWords,
  splitAtSentenceEnds,
  splitSpeechBlocks,
  spokenWords,
} from "./speechBlocks.ts";

const slices = (markdown: string) =>
  splitSpeechBlocks(markdown).map((block) => [
    block.kind,
    markdown.slice(block.sourceStart, block.sourceEnd),
  ]);

describe("splitSpeechBlocks", () => {
  it("returns leaf blocks in reading order with source offsets", () => {
    const markdown = [
      "# Title",
      "",
      "Intro with **bold** and `code`.",
      "",
      "- first item",
      "- second item",
      "  - nested ✅ item",
      "",
      "> quoted line",
      "",
      "---",
      "",
      "| A | B |",
      "| - | - |",
      "| 1 | 2 |",
      "",
      "```ts",
      "const x = 1;",
      "```",
      "",
      "<!-- hidden -->",
    ].join("\n");
    expect(slices(markdown)).toEqual([
      ["heading", "# Title"],
      ["paragraph", "Intro with **bold** and `code`."],
      ["listItem", "first item"],
      ["listItem", "second item"],
      ["listItem", "nested ✅ item"],
      ["blockquote", "quoted line"],
      ["table", "| A | B |\n| - | - |\n| 1 | 2 |"],
      ["code", "```ts\nconst x = 1;\n```"],
    ]);
  });

  it("splits long prose at sentence ends without losing text", () => {
    const sentence = "This sentence is padded out to a useful length for the test. ";
    const markdown = `Lead.\n\n${sentence.repeat(90).trim()}`;
    const blocks = splitSpeechBlocks(markdown);
    expect(blocks.length).toBeGreaterThan(2);
    for (const block of blocks.slice(1)) {
      expect(block.sourceEnd - block.sourceStart).toBeLessThanOrEqual(2_500);
      expect(markdown.slice(block.sourceStart, block.sourceEnd)).toMatch(/^This.*test\.$/s);
    }
    const prose = blocks
      .slice(1)
      .map((block) => markdown.slice(block.sourceStart, block.sourceEnd))
      .join(" ");
    expect(prose).toBe(sentence.repeat(90).trim());
  });
});

describe("splitAtSentenceEnds", () => {
  const pieces = (text: string, max: number) =>
    splitAtSentenceEnds(text, max).map(([start, end]) => text.slice(start, end));

  it.each([
    ["One. Two! Three? Four.", 10, ["One. Two!", "Three?", "Four."]],
    ["One. Two.", 50, ["One. Two."]],
    ["Row a.\nRow b\nRow c", 8, ["Row a.", "Row b", "Row c"]],
    // A sentence longer than the limit is never cut inside.
    [
      "Short. A sentence that is far too long to fit. End.",
      10,
      ["Short.", "A sentence that is far too long to fit.", "End."],
    ],
  ])("splits %j at %i chars", (text, max, expected) => {
    expect(pieces(text, max)).toEqual(expected);
  });
});

describe("plainSpeech", () => {
  it.each([
    [
      "See [the docs](https://example.com/docs) and **bold** _text_.",
      "See the docs and bold text.",
    ],
    ["## Heading", "Heading"],
    ["`src/main.ts` stays as written", "src/main.ts stays as written"],
    ["![diagram of the flow](flow.png)", "diagram of the flow"],
    ["Line one  \nline two <b>bold</b>", "Line one\nline two bold"],
    ["| Name | Cost |\n| --- | --- |\n| A | 12 |", "Name, Cost.\nA, 12."],
    ["```sh\necho hi\n```", "echo hi"],
    ["<!-- note -->", ""],
  ])("speaks %j as %j", (markdown, expected) => {
    expect(plainSpeech(markdown)).toBe(expected);
  });
});

describe("speechWords", () => {
  const words = (markdown: string) =>
    speechWords(markdown).map((word) => [word.norm, markdown.slice(word.start, word.end)]);

  it("finds each spoken word in the markdown, joining words split by inline markup", () => {
    expect(words("Use **un**done `a_b.ts` — see [docs](https://x.test) 👍")).toEqual([
      ["use", "Use"],
      ["undone", "un**done"],
      ["abts", "a_b.ts"],
      ["see", "see"],
      ["docs", "docs"],
    ]);
    expect(words("| A | 1\\* |\n| - | - |\n| x&amp;y | 2 |")).toEqual([
      ["a", "A"],
      ["1", "1\\*"],
      ["xy", "x&amp;y"],
      ["2", "2"],
    ]);
  });

  it("gives the words of the reply's plain speech", () => {
    const markdown =
      "# Title\n\nA **b**c, `d`.\n\n- one\n- two\n\n| H | I |\n| - | - |\n| 1 | 2 |\n\n```sh\necho hi\n```";
    expect(speechWords(markdown).map((word) => word.norm)).toEqual(
      spokenWords(plainSpeech(markdown)).map((word) => word.norm),
    );
  });
});
