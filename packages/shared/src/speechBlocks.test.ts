import { describe, expect, it } from "vite-plus/test";

import { plainSpeech, splitSpeechBlocks } from "./speechBlocks.ts";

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
