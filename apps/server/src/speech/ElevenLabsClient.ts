import type { ReadAloudWord } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import { Headers, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

export const ELEVENLABS_OUTPUT_FORMAT = "mp3_44100_128";
const API_BASE = "https://api.elevenlabs.io/v1";
const REQUEST_TIMEOUT = "90 seconds";
const RATE_LIMIT_BACKOFF = "1500 millis";

// `alignment` maps to the input text; `normalized_alignment` maps to ElevenLabs' rewrite of it.
const TimestampsResponse = Schema.Struct({
  audio_base64: Schema.String,
  alignment: Schema.Struct({
    characters: Schema.Array(Schema.String),
    character_start_times_seconds: Schema.Array(Schema.Finite),
    character_end_times_seconds: Schema.Array(Schema.Finite),
  }),
});

export class ElevenLabsRateLimitedError extends Schema.TaggedError<ElevenLabsRateLimitedError>()(
  "ElevenLabsRateLimitedError",
  {},
) {
  override get message(): string {
    return "ElevenLabs rejected the request with HTTP 429.";
  }
}

export class ElevenLabsRequestError extends Schema.TaggedError<ElevenLabsRequestError>()(
  "ElevenLabsRequestError",
  {
    /** Absent when the request never got an HTTP answer. */
    status: Schema.optional(Schema.Number),
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return this.status === undefined
      ? "ElevenLabs request failed."
      : `ElevenLabs request failed with HTTP ${this.status}.`;
  }
}

export interface ElevenLabsSpeech {
  readonly audio: Uint8Array;
  /** One entry per code point of the request text. */
  readonly characters: ReadonlyArray<string>;
  readonly startTimes: ReadonlyArray<number>;
  readonly endTimes: ReadonlyArray<number>;
}

/** Words are runs of non-space alignment entries; offsets move from code points to UTF-16. */
export function alignmentWords(
  text: string,
  speech: Pick<ElevenLabsSpeech, "characters" | "startTimes" | "endTimes">,
): { readonly words: ReadonlyArray<ReadAloudWord>; readonly durationSeconds: number } {
  const durationSeconds = Math.max(0, ...speech.endTimes);
  const aligned =
    speech.characters.join("") === text &&
    speech.startTimes.length === speech.characters.length &&
    speech.endTimes.length === speech.characters.length;
  // A wrong highlight is worse than none, so a mismatch drops the word timings.
  if (!aligned) return { words: [], durationSeconds };
  const words: Array<ReadAloudWord> = [];
  let word: ReadAloudWord | null = null;
  let voiced = false;
  let offset = 0;
  const flush = () => {
    // Emoji are aligned with zero duration because they are not spoken.
    if (word !== null && voiced) words.push(word);
    word = null;
    voiced = false;
  };
  speech.characters.forEach((character, index) => {
    const startSeconds = speech.startTimes[index];
    const endSeconds = speech.endTimes[index];
    if (startSeconds === undefined || endSeconds === undefined) return;
    if (/^\s+$/u.test(character)) {
      flush();
    } else {
      word = {
        spokenStart: word === null ? offset : word.spokenStart,
        spokenEnd: offset + character.length,
        startSeconds: word === null ? startSeconds : word.startSeconds,
        endSeconds,
      };
      if (endSeconds > startSeconds) voiced = true;
    }
    offset += character.length;
  });
  flush();
  // The last character is stretched to the end of the audio, past the end of speech.
  const last = words.at(-1);
  if (last !== undefined) {
    words[words.length - 1] = {
      ...last,
      endSeconds: Math.max(last.startSeconds, Math.min(last.endSeconds, durationSeconds - 0.3)),
    };
  }
  return { words, durationSeconds };
}

export class ElevenLabsClient extends Context.Service<
  ElevenLabsClient,
  {
    readonly synthesize: (input: {
      readonly apiKey: Redacted.Redacted<string>;
      readonly voiceId: string;
      readonly modelId: string;
      readonly text: string;
      readonly previousText?: string;
      readonly nextText?: string;
    }) => Effect.Effect<ElevenLabsSpeech, ElevenLabsRequestError | ElevenLabsRateLimitedError>;
  }
>()("t3/speech/ElevenLabsClient") {}

const make = Effect.gen(function* () {
  const client = yield* HttpClient.HttpClient;
  const redactedHeaderNames = [
    ...Headers.CurrentRedactedNames.defaultValue(),
    // Kept out of client spans and error renderings.
    "xi-api-key",
  ];

  const request = Effect.fn("ElevenLabsClient.request")(function* (
    input: Parameters<ElevenLabsClient["Service"]["synthesize"]>[0],
  ) {
    const response = yield* HttpClientRequest.post(
      `${API_BASE}/text-to-speech/${encodeURIComponent(input.voiceId)}/with-timestamps`,
      { urlParams: { output_format: ELEVENLABS_OUTPUT_FORMAT } },
    ).pipe(
      HttpClientRequest.setHeader("xi-api-key", Redacted.value(input.apiKey)),
      HttpClientRequest.bodyJsonUnsafe({
        text: input.text,
        model_id: input.modelId,
        ...(input.previousText ? { previous_text: input.previousText } : {}),
        ...(input.nextText ? { next_text: input.nextText } : {}),
      }),
      client.execute,
      Effect.timeout(REQUEST_TIMEOUT),
      Effect.mapError((cause) => new ElevenLabsRequestError({ cause })),
    );
    if (response.status === 429) return yield* new ElevenLabsRateLimitedError();
    if (response.status < 200 || response.status >= 300) {
      return yield* new ElevenLabsRequestError({ status: response.status });
    }
    const body = yield* HttpClientResponse.schemaBodyJson(TimestampsResponse)(response).pipe(
      Effect.mapError((cause) => new ElevenLabsRequestError({ status: response.status, cause })),
    );
    return {
      audio: Buffer.from(body.audio_base64, "base64"),
      characters: body.alignment.characters,
      startTimes: body.alignment.character_start_times_seconds,
      endTimes: body.alignment.character_end_times_seconds,
    } satisfies ElevenLabsSpeech;
  });

  return ElevenLabsClient.of({
    synthesize: Effect.fn("ElevenLabsClient.synthesize")(
      function* (input) {
        return yield* request(input);
      },
      // Concurrency limits answer 429 too; one spaced retry covers a brief overlap.
      Effect.retry({
        times: 1,
        schedule: Schedule.spaced(RATE_LIMIT_BACKOFF),
        while: (error) => error._tag === "ElevenLabsRateLimitedError",
      }),
      Effect.provideService(Headers.CurrentRedactedNames, redactedHeaderNames),
    ),
  });
});

export const layer = Layer.effect(ElevenLabsClient, make);
