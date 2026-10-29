import { describe, expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import { HttpClient, HttpClientResponse } from "effect/http";

import * as ElevenLabsClient from "./ElevenLabsClient.ts";

const RequestBody = Schema.fromJsonString(
  Schema.Struct({
    text: Schema.String,
    model_id: Schema.String,
    previous_text: Schema.optional(Schema.String),
    next_text: Schema.optional(Schema.String),
  }),
);
const decodeBody = Schema.decodeUnknownSync(RequestBody);

interface SeenRequest {
  readonly url: URL;
  readonly apiKey: string | undefined;
  readonly body: typeof RequestBody.Type;
}

const fakeElevenLabs = (answer: (request: SeenRequest) => Effect.Effect<Response>) =>
  ElevenLabsClient.layer.pipe(
    Layer.provide(
      Layer.succeed(
        HttpClient.HttpClient,
        HttpClient.make((request, url) => {
          const body =
            request.body._tag === "Uint8Array"
              ? decodeBody(new TextDecoder().decode(request.body.body))
              : decodeBody("{}");
          return answer({ url, apiKey: request.headers["xi-api-key"], body }).pipe(
            Effect.map((response) => HttpClientResponse.fromWeb(request, response)),
          );
        }),
      ),
    ),
  );

const speechResponse = (text: string) =>
  Response.json({
    audio_base64: Buffer.from([1, 2, 3]).toString("base64"),
    alignment: {
      characters: Array.from(text),
      character_start_times_seconds: Array.from(text, (_character, index) => index * 0.1),
      character_end_times_seconds: Array.from(text, (_character, index) => (index + 1) * 0.1),
    },
    normalized_alignment: { characters: [" "], character_start_times_seconds: [0] },
  });

const synthesize = ElevenLabsClient.ElevenLabsClient.use((client) =>
  client.synthesize({
    apiKey: Redacted.make("synthetic-eleven-key"),
    voiceId: "voice/1",
    modelId: "eleven_multilingual_v2",
    text: "Hi there",
    previousText: "Before.",
    nextText: "After.",
  }),
);

describe("ElevenLabsClient", () => {
  it.effect("requests MP3 with timestamps and keeps the input-text alignment", () =>
    Effect.gen(function* () {
      const seen: Array<SeenRequest> = [];
      const speech = yield* synthesize.pipe(
        Effect.provide(
          fakeElevenLabs((request) =>
            Effect.sync(() => {
              seen.push(request);
              return speechResponse(request.body.text);
            }),
          ),
        ),
      );
      expect(seen).toHaveLength(1);
      expect(seen[0]?.url.pathname).toBe("/v1/text-to-speech/voice%2F1/with-timestamps");
      expect(seen[0]?.url.searchParams.get("output_format")).toBe("mp3_44100_128");
      expect(seen[0]?.apiKey).toBe("synthetic-eleven-key");
      expect(seen[0]?.body).toEqual({
        text: "Hi there",
        model_id: "eleven_multilingual_v2",
        previous_text: "Before.",
        next_text: "After.",
      });
      expect([...speech.audio]).toEqual([1, 2, 3]);
      expect(speech.characters.join("")).toBe("Hi there");
    }),
  );

  it.effect("retries one rate-limited answer and reports a second as rate limited", () =>
    Effect.gen(function* () {
      for (const limitedAnswers of [1, 2]) {
        let calls = 0;
        const firstAnswered = yield* Deferred.make<void>();
        const fiber = yield* synthesize.pipe(
          Effect.provide(
            fakeElevenLabs((request) =>
              Effect.gen(function* () {
                calls += 1;
                yield* Deferred.succeed(firstAnswered, undefined);
                return calls <= limitedAnswers
                  ? new Response("busy", { status: 429 })
                  : speechResponse(request.body.text);
              }),
            ),
          ),
          Effect.result,
          Effect.forkChild(),
        );
        yield* Deferred.await(firstAnswered);
        yield* TestClock.adjust("1500 millis");
        const result = yield* Fiber.join(fiber);
        expect(calls).toBe(2);
        expect(result._tag === "Success" ? "speech" : result.failure._tag).toBe(
          limitedAnswers === 1 ? "speech" : "ElevenLabsRateLimitedError",
        );
      }
    }),
  );

  it.effect("reports other HTTP failures with their status and no retry", () =>
    Effect.gen(function* () {
      let calls = 0;
      const error = yield* synthesize.pipe(
        Effect.provide(
          fakeElevenLabs(() =>
            Effect.sync(() => {
              calls += 1;
              return new Response("unauthorized", { status: 401 });
            }),
          ),
        ),
        Effect.flip,
      );
      expect(calls).toBe(1);
      expect(error).toMatchObject({ _tag: "ElevenLabsRequestError", status: 401 });
    }),
  );
});

describe("alignmentWords", () => {
  it("keeps UTF-16 word offsets, skips silent emoji and ends the last word before the tail", () => {
    const text = "Done 👍 now";
    const characters = Array.from(text);
    const timings = ElevenLabsClient.alignmentWords(text, {
      characters,
      // "👍" is aligned with zero duration; the final "w" is stretched to the audio end.
      startTimes: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.5, 0.5, 0.6, 0.7],
      endTimes: [0.1, 0.2, 0.3, 0.4, 0.5, 0.5, 0.5, 0.6, 0.7, 2],
    });
    expect(timings.durationSeconds).toBe(2);
    expect(timings.words).toEqual([
      { spokenStart: 0, spokenEnd: 4, startSeconds: 0, endSeconds: 0.4 },
      { spokenStart: 8, spokenEnd: 11, startSeconds: 0.5, endSeconds: 1.7 },
    ]);
    expect(text.slice(8, 11)).toBe("now");
  });

  it("drops word timings when the alignment does not reproduce the text", () => {
    expect(
      ElevenLabsClient.alignmentWords("Hello", {
        characters: ["H", "i"],
        startTimes: [0, 0.1],
        endTimes: [0.1, 0.2],
      }).words,
    ).toEqual([]);
  });
});
