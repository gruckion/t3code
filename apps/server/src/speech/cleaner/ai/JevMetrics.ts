import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as ServerConfig from "../../../config.ts";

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

const JevClassifier = Schema.Literals(["block", "hash", "number"]);
export type JevClassifier = typeof JevClassifier.Type;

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
  yield* logJevUsage({ classifier, input, output });
});

const encodeUsageLine = Schema.encodeEffect(
  Schema.fromJsonString(
    Schema.Struct({
      at: Schema.String,
      classifier: JevClassifier,
      input: Schema.optional(Schema.Number),
      output: Schema.optional(Schema.Number),
      usd: Schema.Number,
    }),
  ),
);

/**
 * One line per Jev request in `jev-usage.ndjson`, next to the server trace, so a day's cost can
 * be summed. Metrics reach no file unless an OTLP collector is set. A failed write loses the line.
 */
const logJevUsage = Effect.fnUntraced(function* (usage: {
  readonly classifier: JevClassifier;
  readonly input: number | undefined;
  readonly output: number | undefined;
}) {
  const config = yield* Effect.serviceOption(ServerConfig.ServerConfig);
  const fs = yield* Effect.serviceOption(FileSystem.FileSystem);
  const path = yield* Effect.serviceOption(Path.Path);
  if (Option.isNone(config) || Option.isNone(fs) || Option.isNone(path)) return;
  const at = DateTime.formatIso(yield* DateTime.now);
  const usd = usage.input === undefined ? 0 : usage.input * USD_PER_INPUT_TOKEN;
  const file = path.value.join(
    path.value.dirname(config.value.serverTracePath),
    "jev-usage.ndjson",
  );
  yield* encodeUsageLine({ at, ...usage, usd }).pipe(
    Effect.flatMap((line) => fs.value.writeFileString(file, `${line}\n`, { flag: "a" })),
    Effect.ignore,
  );
});
