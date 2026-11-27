import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import { fakeHttpClient } from "../ai/fakeHttpClient.testkit.ts";
import { NumberReading } from "../ai/NumberClassifier.ts";
import * as SpeechCleaner from "../engine/SpeechCleaner.ts";
import * as SpeechCleanerLive from "../SpeechCleanerLive.ts";

const Body = Schema.Struct({
  state: Schema.Struct({
    candidates: Schema.Array(Schema.Struct({ value: Schema.String, context: Schema.String })),
  }),
});
const decodeBody = Schema.decodeUnknownSync(Body);

/** Jev's answer for each candidate value, as if it read the sentence. */
const jev = (readings: Readonly<Record<string, NumberReading>>, seen: Array<string> = []) =>
  fakeHttpClient(({ body }) =>
    Effect.sync(() => {
      const { candidates } = decodeBody(body).state;
      const answers = Object.fromEntries(
        candidates.map(({ value }, index) => {
          seen.push(value);
          const reading = readings[value] ?? "leave";
          const probabilities = Object.fromEntries(
            NumberReading.literals.map((option) => [option, option === reading ? 0.95 : 0.05 / 7]),
          );
          return [`number_${index}`, { type: "choice", probabilities }];
        }),
      );
      return Response.json({ answers });
    }),
  );

const clean = (text: string, http: ReturnType<typeof jev>, classifier = true) =>
  SpeechCleaner.SpeechCleaner.use((cleaner) => cleaner.replace(text)).pipe(
    Effect.provide(
      SpeechCleanerLive.layer({
        enabled: false,
        codeEnabled: false,
        hashEnabled: classifier,
        apiKey: Redacted.make(""),
        apiUrl: "",
        model: "",
        classifier: {
          apiKey: Redacted.make("synthetic-jev-key"),
          model: "test-jev",
          apiUrl: "http://classifier.test",
        },
      }).pipe(Layer.provide(http)),
    ),
  );

it.effect("numbers are read the way Jev classifies them in context", () =>
  Effect.gen(function* () {
    const http = jev({
      "130,348": "amount",
      "211,183": "amount",
      "3.3/s": "amount",
      "1.6/s": "amount",
      "11:00": "clock-time",
      "12:00": "clock-time",
      "14:05": "clock-time",
      "20 s": "amount",
      "14 h": "amount",
      "200ms": "amount",
      "1 h": "amount",
      "5 min": "duration",
      "v1.2": "version",
      "1.2.3": "version",
      "192.168.0.1": "address",
      "3:1": "ratio",
      "1:23": "duration",
      "1:02:03": "duration",
      "2026-11-26": "date",
      "2026-02-30": "date",
    });
    const cases: ReadonlyArray<readonly [string, string]> = [
      [
        "**Frames:** 130,348 of 211,183 videos. Speed fell from about 3.3/s (11:00–12:00) to about 1.6/s, after 20 s, about 14 h.",
        "**Frames:** 130348 of 211183 videos. Speed fell from about 3 point 3 per second (11 o'clock to 12 o'clock) to about 1 point 6 per second, after 20 seconds, about 14 hours.",
      ],
      [
        "Ship v1.2 then 1.2.3 to 192.168.0.1.",
        "Ship v1 point 2 then 1 dot 2 dot 3 to 192.168.0.1.",
      ],
      [
        "Odds 3:1, clip 1:23 or 1:02:03.",
        "Odds 3 to 1, clip 1 minute 23 seconds or 1 hour 2 minutes 3 seconds.",
      ],
      [
        "Ran 2026-11-26 at 14:05 in 200ms for 1 h.",
        "Ran 26th November 2026 at 14 oh 5 in 200 milliseconds for 1 hour.",
      ],
      ["Not a day: 2026-02-30.", "Not a day: 2026-02-30."],
      ["Run `sleep 20 s` after 20 s.", "Run `sleep 20 s` after 20 seconds."],
      ["Retry every 5 min.", "Retry every 5 minutes."],
    ];
    for (const [source, expected] of cases)
      expect((yield* clean(source, http)).text).toBe(expected);
  }),
);

it.effect("numbers stay as written when Jev is not configured or unsure", () =>
  Effect.gen(function* () {
    const seen: Array<string> = [];
    const source = "Speed 3.3/s for 20 s.";
    expect((yield* clean(source, jev({}, seen), false)).text).toBe(source);
    expect(seen).toEqual([]);
    expect((yield* clean(source, jev({}, seen))).text).toBe(source);
    expect(seen).toEqual(["3.3/s", "20 s"]);
  }),
);
