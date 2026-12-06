import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import {
  increment,
  jevCostUsdTotal,
  jevRequestDuration,
  jevRequestsTotal,
  jevTokensTotal,
  withMetrics,
} from "../../../observability/Metrics.ts";

// jev-latest list price: $0.042 per million input tokens, and output tokens are free.
const USD_PER_INPUT_TOKEN = 0.042 / 1_000_000;

export type JevClassifier = "block" | "hash" | "number";

/** The token counts Jev returns with each answer. */
export const JevUsage = Schema.optional(
  Schema.Struct({
    input_tokens: Schema.optional(Schema.Number),
    output_tokens: Schema.optional(Schema.Number),
  }),
);

/** Counts and times one Jev request. */
export const withJevMetrics = (classifier: JevClassifier) =>
  withMetrics({ counter: jevRequestsTotal, timer: jevRequestDuration, attributes: { classifier } });

export const recordJevUsage = Effect.fnUntraced(function* (
  classifier: JevClassifier,
  usage: typeof JevUsage.Type,
) {
  if (usage === undefined) return;
  const { input_tokens: input, output_tokens: output } = usage;
  if (input !== undefined) {
    yield* increment(jevTokensTotal, { classifier, direction: "input" }, input);
    yield* increment(jevCostUsdTotal, { classifier }, input * USD_PER_INPUT_TOKEN);
  }
  if (output !== undefined)
    yield* increment(jevTokensTotal, { classifier, direction: "output" }, output);
});
