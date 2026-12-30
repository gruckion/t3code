import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Metric from "effect/Metric";
import * as Path from "effect/Path";
import * as Redacted from "effect/Redacted";

import * as ServerConfig from "../../../config.ts";
import { fakeHttpClient } from "./fakeHttpClient.testkit.ts";
import * as NumberClassifier from "./NumberClassifier.ts";

it.effect("a Jev request counts and logs its outcome, tokens and calculated cost", () =>
  Effect.gen(function* () {
    const classifier = yield* NumberClassifier.NumberClassifier;
    yield* classifier.classify([{ value: "3.3", context: "rate is 3.3/s" }]);
    const counters = new Map(
      (yield* Metric.snapshot).flatMap((snapshot) =>
        snapshot.id.startsWith("t3_speech_cleaner_jev") &&
        snapshot.attributes?.["classifier"] === "number" &&
        snapshot.type === "Counter"
          ? [
              [
                `${snapshot.id} ${snapshot.attributes["direction"] ?? snapshot.attributes["outcome"] ?? ""}`,
                Number(snapshot.state.count),
              ],
            ]
          : [],
      ),
    );
    expect(counters.get("t3_speech_cleaner_jev_requests_total success")).toBe(1);
    expect(counters.get("t3_speech_cleaner_jev_tokens_total input")).toBe(1_000_000);
    expect(counters.get("t3_speech_cleaner_jev_tokens_total output")).toBe(12);
    expect(counters.get("t3_speech_cleaner_jev_cost_usd_total ")).toBeCloseTo(0.042);
    const { serverTracePath } = yield* ServerConfig.ServerConfig;
    const path = yield* Path.Path;
    const log = yield* (yield* FileSystem.FileSystem).readFileString(
      path.join(path.dirname(serverTracePath), "jev-usage.ndjson"),
    );
    expect(log).toMatch(
      /^\{"at":"[^"]+","classifier":"number","input":1000000,"output":12,"usd":0\.042\d*\}\n$/,
    );
  }).pipe(
    Effect.provide(
      Layer.merge(
        ServerConfig.layerTest(process.cwd(), { prefix: "t3-jev-usage-" }).pipe(
          Layer.provideMerge(NodeServices.layer),
        ),
        NumberClassifier.layer({
          apiKey: Redacted.make("unused"),
          apiUrl: "http://127.0.0.1:1",
          model: "jev-latest",
        }).pipe(
          Layer.provide(
            fakeHttpClient(() =>
              Effect.succeed(
                Response.json({
                  answers: { number_0: { type: "choice", probabilities: { amount: 1 } } },
                  usage: { input_tokens: 1_000_000, output_tokens: 12 },
                }),
              ),
            ),
          ),
        ),
      ),
    ),
  ),
);
