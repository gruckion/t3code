import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { NarrationFailed } from "../ai/Narration.ts";
import * as TableNarrator from "../ai/TableNarrator.ts";
import { createSpeechCleaner } from "../engine/Replacer.ts";
import { markdownTables } from "./markdownTables.ts";

const table = "| Site | Cost |\n| --- | ---: |\n| A | -£12 |\n| B | £34 |";

it.effect(
  "GFM parsing rewrites real tables, preserving all surrounding text and fenced examples",
  () =>
    Effect.gen(function* () {
      const seen: string[] = [];
      const input = `Before my_file.\n\n${table}\n\n\`\`\`md\n${table}\n\`\`\`\n\nAfter.`;
      const clean = yield* createSpeechCleaner([markdownTables]);
      const result = yield* clean(input).pipe(
        Effect.provideService(TableNarrator.TableNarrator, {
          narrate: (text) =>
            Effect.sync(() => {
              seen.push(text);
              return "Site A costs minus twelve pounds; site B costs thirty-four pounds.";
            }),
        }),
      );
      expect(seen).toEqual([table]);
      expect(result.text).toBe(
        `Before my_file.\n\nSite A costs minus twelve pounds; site B costs thirty-four pounds.\n\n\`\`\`md\n${table}\n\`\`\`\n\nAfter.`,
      );
    }),
);

it.effect("a failed table leaves the complete input intact, including earlier tables", () =>
  Effect.gen(function* () {
    let calls = 0;
    const input = `${table}\n\nBetween.\n\n${table}`;
    const clean = yield* createSpeechCleaner([markdownTables]);
    const result = yield* clean(input).pipe(
      Effect.provideService(TableNarrator.TableNarrator, {
        narrate: () =>
          ++calls === 1
            ? Effect.succeed("first")
            : Effect.fail(new NarrationFailed({ reason: "provider" })),
      }),
    );
    expect(result.text).toBe(input);
    expect(result.skipped).toEqual(["markdown-tables"]);
  }),
);
