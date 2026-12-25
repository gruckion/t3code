import * as NodeServices from "@effect/platform-node/NodeServices";
import type { ReadAloudSettings } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as Clock from "effect/Clock";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import { HttpClient, HttpClientResponse } from "effect/http";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import * as ReadAloud from "./ReadAloud.ts";
import { readAloudAudioPath, readAloudCacheKeyParts } from "./readAloudCachePaths.ts";

const decodeBody = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      // Jev requests carry candidates in `state` instead of text.
      text: Schema.optional(Schema.String),
      model_id: Schema.optional(Schema.String),
      previous_text: Schema.optional(Schema.String),
      next_text: Schema.optional(Schema.String),
      state: Schema.optional(
        Schema.Struct({ candidates: Schema.Array(Schema.Struct({ value: Schema.String })) }),
      ),
    }),
  ),
);

type SpeechRequest = ReturnType<typeof decodeBody> & {
  readonly path: string;
  readonly text: string;
};

const speechResponse = (text: string) =>
  Response.json({
    audio_base64: Buffer.from([7, 7, 7]).toString("base64"),
    alignment: {
      characters: Array.from(text),
      character_start_times_seconds: Array.from(text, (_character, index) => index * 0.1),
      character_end_times_seconds: Array.from(text, (_character, index) => (index + 1) * 0.1),
    },
  });

const layerConfig = ServerConfig.ServerConfig.layerTest(process.cwd(), {
  prefix: "t3-read-aloud-test-",
});

const layerReadAloud = (
  settings: Partial<ReadAloudSettings>,
  answer: (request: SpeechRequest) => Effect.Effect<Response> = (request) =>
    Effect.succeed(speechResponse(request.text)),
) =>
  ReadAloud.layer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        ServerSettingsService.layerTest({ readAloud: settings }),
        Layer.succeed(
          HttpClient.HttpClient,
          HttpClient.make((request, url) => {
            const body = decodeBody(
              request.body._tag === "Uint8Array"
                ? new TextDecoder().decode(request.body.body)
                : "{}",
            );
            return answer({
              ...body,
              text: body.text === undefined ? "" : body.text,
              path: url.pathname,
            }).pipe(Effect.map((response) => HttpClientResponse.fromWeb(request, response)));
          }),
        ),
        ServerSecretStore.layer.pipe(Layer.provide(layerConfig)),
        layerConfig,
        // Keys in the developer's shell must not configure the service under test.
        ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} })),
      ),
    ),
    Layer.provideMerge(NodeServices.layer),
  );

const KEYS = { elevenLabsApiKey: "synthetic-eleven", jevApiKey: "synthetic-jev" };
const MARKDOWN =
  "Hello **there**.\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\nLast [line](https://x.test).";

describe("ReadAloud", () => {
  it.effect("reports not-configured until both the ElevenLabs and Jev keys are set", () =>
    Effect.gen(function* () {
      for (const settings of [{}, { elevenLabsApiKey: "only-eleven" }, { jevApiKey: "only-jev" }]) {
        const error = yield* ReadAloud.ReadAloud.use((readAloud) =>
          readAloud.prepare({ markdown: MARKDOWN }),
        ).pipe(Effect.provide(layerReadAloud(settings)), Effect.flip);
        expect(error).toMatchObject({ _tag: "ReadAloudError", reason: "not-configured" });
      }
      const prepared = yield* ReadAloud.ReadAloud.use((readAloud) =>
        readAloud.prepare({ markdown: MARKDOWN }),
      ).pipe(Effect.provide(layerReadAloud(KEYS)));
      expect(prepared.blocks.map((block) => block.kind)).toEqual([
        "paragraph",
        "table",
        "paragraph",
      ]);
    }),
  );

  it.effect(
    "speaks cleaned blocks with neighbour context and reuses cached audio until regenerated",
    () =>
      Effect.gen(function* () {
        const requests: Array<SpeechRequest> = [];
        yield* Effect.gen(function* () {
          const readAloud = yield* ReadAloud.ReadAloud;
          const config = yield* ServerConfig.ServerConfig;
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const first = yield* readAloud.synthesize({ markdown: MARKDOWN, blockIndex: 0 });
          expect(first.spokenText).toBe("Hello there.");
          expect(
            first.words.map((word) => first.spokenText.slice(word.spokenStart, word.spokenEnd)),
          ).toEqual(["Hello", "there."]);
          expect(
            first.segments.map((segment) => [
              segment.kind,
              MARKDOWN.slice(segment.sourceStart, segment.sourceEnd),
              first.spokenText.slice(segment.spokenStart, segment.spokenEnd),
            ]),
          ).toEqual([["verbatim", "Hello **there**.", "Hello there."]]);
          expect(first.audioUrl).toMatch(/^\/api\/assets\/[^/]+\/[0-9a-f]{64}\.mp3$/);
          const cacheKey = first.audioUrl.slice(
            -"0".repeat(64).length - ".mp3".length,
            -".mp3".length,
          );
          const audioPath = readAloudAudioPath(path, config.stateDir, cacheKey);
          expect(audioPath).not.toBeNull();
          if (audioPath !== null) {
            expect([...(yield* fileSystem.readFile(audioPath))]).toEqual([7, 7, 7]);
          }

          const last = yield* readAloud.synthesize({ markdown: MARKDOWN, blockIndex: 2 });
          expect(last.spokenText).toBe("Last line.");

          expect(yield* readAloud.synthesize({ markdown: MARKDOWN, blockIndex: 0 })).toMatchObject({
            spokenText: first.spokenText,
            words: first.words,
          });
          expect(requests).toHaveLength(2);
          yield* readAloud.synthesize({ markdown: MARKDOWN, blockIndex: 0, regenerate: true });
          expect(requests).toHaveLength(3);
        }).pipe(
          Effect.provide(
            layerReadAloud(KEYS, (request) =>
              Effect.sync(() => {
                requests.push(request);
                return speechResponse(request.text);
              }),
            ),
          ),
        );
        expect(requests[0]).toMatchObject({
          path: "/v1/text-to-speech/IKne3meq5aSn9XLyUdCD/with-timestamps",
          model_id: "eleven_multilingual_v2",
          text: "Hello there.",
        });
        // A table is no useful prosody context for the paragraphs around it.
        expect(requests[0]?.next_text).toBeUndefined();
        expect(requests[1]?.previous_text).toBeUndefined();
      }),
  );

  it.effect(
    "gives each clip a new cache entry when its voice, model, text or context changes",
    () =>
      Effect.gen(function* () {
        const requests: Array<SpeechRequest> = [];
        yield* Effect.gen(function* () {
          const readAloud = yield* ReadAloud.ReadAloud;
          const settings = yield* ServerSettingsService;
          // Block 1 is the clip "Two."; block 0 is its context.
          const cacheKey = (markdown: string) =>
            readAloud
              .synthesize({ markdown, blockIndex: 1 })
              .pipe(Effect.map((result) => result.audioUrl.slice(-68, -4)));
          const base = yield* cacheKey("One.\n\nTwo.");
          expect(yield* cacheKey("One.\n\nTwo.")).toBe(base);
          expect(requests).toHaveLength(1);
          const keys = [base, yield* cacheKey("Zero.\n\nTwo."), yield* cacheKey("One.\n\nThree.")];
          yield* settings.updateSettings({ readAloud: { ...KEYS, voiceId: "voice-2" } });
          keys.push(yield* cacheKey("One.\n\nTwo."));
          yield* settings.updateSettings({
            readAloud: { ...KEYS, voiceId: "voice-2", modelId: "model-2" },
          });
          keys.push(yield* cacheKey("One.\n\nTwo."));
          expect(new Set(keys).size).toBe(5);
          expect(requests).toHaveLength(5);
        }).pipe(
          Effect.provide(
            layerReadAloud(KEYS, (request) =>
              Effect.sync(() => {
                requests.push(request);
                return speechResponse(request.text);
              }),
            ),
          ),
        );
        expect(
          requests.map(({ path, model_id, text, previous_text }) => ({
            voice: path.split("/")[3],
            model_id,
            text,
            previous_text,
          })),
        ).toEqual([
          {
            voice: "IKne3meq5aSn9XLyUdCD",
            model_id: "eleven_multilingual_v2",
            text: "Two.",
            previous_text: "One.",
          },
          {
            voice: "IKne3meq5aSn9XLyUdCD",
            model_id: "eleven_multilingual_v2",
            text: "Two.",
            previous_text: "Zero.",
          },
          {
            voice: "IKne3meq5aSn9XLyUdCD",
            model_id: "eleven_multilingual_v2",
            text: "Three.",
            previous_text: "One.",
          },
          {
            voice: "voice-2",
            model_id: "eleven_multilingual_v2",
            text: "Two.",
            previous_text: "One.",
          },
          { voice: "voice-2", model_id: "model-2", text: "Two.", previous_text: "One." },
        ]);
      }),
  );

  it("keys the cache on every input of a clip, including the audio format", () => {
    const clip = {
      voiceId: "voice",
      modelId: "model",
      outputFormat: "mp3_44100_128",
      text: "Two.",
      previousText: "One.",
      nextText: "Three.",
    };
    const keys = [
      clip,
      { ...clip, voiceId: "voice-2" },
      { ...clip, modelId: "model-2" },
      { ...clip, outputFormat: "mp3_44100_64" },
      { ...clip, text: "Two!" },
      { ...clip, previousText: "Zero." },
      { ...clip, nextText: "Four." },
    ].map((input) => readAloudCacheKeyParts(input).join("\u0000"));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it.effect("a cache hit marks its audio in use, so storage cleanup keeps it while it plays", () =>
    Effect.gen(function* () {
      const readAloud = yield* ReadAloud.ReadAloud;
      const config = yield* ServerConfig.ServerConfig;
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const first = yield* readAloud.synthesize({ markdown: "Hello.", blockIndex: 0 });
      const audioPath = readAloudAudioPath(path, config.stateDir, first.audioUrl.slice(-68, -4));
      expect(audioPath).not.toBeNull();
      if (audioPath === null) return;
      // utimes takes seconds.
      yield* fileSystem.utimes(audioPath, 1, 1);
      yield* TestClock.adjust("10 days");
      yield* readAloud.synthesize({ markdown: "Hello.", blockIndex: 0 });
      const modified = Option.map((yield* fileSystem.stat(audioPath)).mtime, (date) =>
        date.getTime(),
      );
      expect(modified).toEqual(Option.some(yield* Clock.currentTimeMillis));
    }).pipe(Effect.provide(layerReadAloud(KEYS))),
  );

  it.effect("speaks a long block in sentence chunks with one block-relative word timeline", () =>
    Effect.gen(function* () {
      const requests: Array<SpeechRequest> = [];
      const sentences = Array.from(
        { length: 12 },
        (_value, index) => `Sentence number ${index} keeps this paragraph long enough to chunk.`,
      );
      const markdown = sentences.join(" ");
      yield* Effect.gen(function* () {
        const readAloud = yield* ReadAloud.ReadAloud;
        yield* readAloud.prepare({ markdown });
        const first = yield* readAloud.synthesize({ markdown, blockIndex: 0 });
        expect(first.chunkCount).toBeGreaterThan(1);
        expect(first.chunkEnd - first.chunkStart).toBeLessThanOrEqual(400);
        const chunks = [first];
        for (let chunkIndex = 1; chunkIndex < first.chunkCount; chunkIndex += 1) {
          chunks.push(yield* readAloud.synthesize({ markdown, blockIndex: 0, chunkIndex }));
        }
        // Chunks cover the block in order, and word offsets point into the block's text.
        expect(
          chunks.map((chunk) => first.spokenText.slice(chunk.chunkStart, chunk.chunkEnd)).join(" "),
        ).toBe(first.spokenText);
        const second = chunks[1];
        expect(second?.words[0]).toMatchObject({
          spokenStart: second?.chunkStart,
          startSeconds: 0,
        });
        expect(requests.map((request) => request.text)).toEqual(
          chunks.map((chunk) => first.spokenText.slice(chunk.chunkStart, chunk.chunkEnd)),
        );
        expect(requests[0]?.previous_text).toBeUndefined();
        expect(requests[0]?.next_text).toBe(requests[1]?.text);
        expect(requests[1]?.previous_text).toBe(requests[0]?.text);
        yield* readAloud.synthesize({ markdown, blockIndex: 0, chunkIndex: 1 });
        expect(requests).toHaveLength(chunks.length);
      }).pipe(
        Effect.provide(
          layerReadAloud(KEYS, (request) =>
            Effect.sync(() => {
              requests.push(request);
              return speechResponse(request.text);
            }),
          ),
        ),
      );
    }),
  );

  it.effect(
    "cleans only the requested block and the next one, so stopping early saves the rest",
    () =>
      Effect.gen(function* () {
        const classified: Array<string> = [];
        const hashes = ["aaaaaaa1", "bbbbbbb2", "ccccccc3", "ddddddd4"];
        const markdown = hashes.map((hash) => `Git commit \`${hash}\` landed.`).join("\n\n");
        yield* Effect.gen(function* () {
          const readAloud = yield* ReadAloud.ReadAloud;
          yield* readAloud.prepare({ markdown });
          expect(classified).toEqual([]);
          yield* readAloud.synthesize({ markdown, blockIndex: 0 });
          yield* Effect.yieldNow;
          expect(classified.toSorted()).toEqual(["aaaaaaa1", "bbbbbbb2"]);
        }).pipe(
          Effect.provide(
            layerReadAloud(KEYS, (request) =>
              Effect.sync(() => {
                const value = request.state?.candidates[0]?.value;
                if (value !== undefined) classified.push(value);
                return speechResponse(request.text);
              }),
            ),
          ),
        );
      }),
  );

  it.effect("passes the plain text of neighbouring prose as context", () =>
    Effect.gen(function* () {
      const requests: Array<SpeechRequest> = [];
      yield* ReadAloud.ReadAloud.use((readAloud) =>
        readAloud.synthesize({ markdown: "One.\n\n- Two\n\n# Three", blockIndex: 1 }),
      ).pipe(
        Effect.provide(
          layerReadAloud({ ...KEYS, voiceId: "voice-x", modelId: "model-y" }, (request) =>
            Effect.sync(() => {
              requests.push(request);
              return speechResponse(request.text);
            }),
          ),
        ),
      );
      expect(requests).toEqual([
        {
          path: "/v1/text-to-speech/voice-x/with-timestamps",
          text: "Two",
          model_id: "model-y",
          previous_text: "One.",
          next_text: "Three",
        },
      ]);
    }),
  );

  it.effect("reports a provider rate limit that outlasts the retry", () =>
    Effect.gen(function* () {
      const answered = yield* Deferred.make<void>();
      const fiber = yield* ReadAloud.ReadAloud.use((readAloud) =>
        readAloud.synthesize({ markdown: "Hello.", blockIndex: 0 }),
      ).pipe(
        Effect.provide(
          layerReadAloud(KEYS, () =>
            Deferred.succeed(answered, undefined).pipe(
              Effect.as(new Response("busy", { status: 429 })),
            ),
          ),
        ),
        Effect.flip,
        Effect.forkChild(),
      );
      yield* Deferred.await(answered);
      yield* TestClock.adjust("1500 millis");
      expect(yield* Fiber.join(fiber)).toMatchObject({
        _tag: "ReadAloudError",
        reason: "rate-limited",
      });
    }),
  );
});
