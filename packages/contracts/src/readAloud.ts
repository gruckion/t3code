import * as Schema from "effect/Schema";

import { NonNegativeInt } from "./baseSchemas.ts";

/** ElevenLabs "Charlie". */
export const READ_ALOUD_DEFAULT_VOICE_ID = "IKne3meq5aSn9XLyUdCD";
export const READ_ALOUD_DEFAULT_MODEL_ID = "eleven_multilingual_v2";

export const ReadAloudSpeed = Schema.Literals(["slow", "normal", "fast", "faster"]);
export type ReadAloudSpeed = typeof ReadAloudSpeed.Type;

export const READ_ALOUD_SPEEDS: ReadonlyArray<{
  readonly value: ReadAloudSpeed;
  readonly label: string;
  readonly playbackRate: number;
}> = [
  { value: "slow", label: "Slow", playbackRate: 0.85 },
  { value: "normal", label: "Normal", playbackRate: 1 },
  { value: "fast", label: "Fast", playbackRate: 1.25 },
  { value: "faster", label: "Faster", playbackRate: 1.5 },
];

export const ReadAloudBlockKind = Schema.Literals([
  "paragraph",
  "heading",
  "listItem",
  "blockquote",
  "table",
  "code",
  "html",
]);
export type ReadAloudBlockKind = typeof ReadAloudBlockKind.Type;

/** Offsets are UTF-16 indexes into the reply's markdown, the same space as mdast positions. */
export const ReadAloudBlock = Schema.Struct({
  kind: ReadAloudBlockKind,
  sourceStart: NonNegativeInt,
  sourceEnd: NonNegativeInt,
});
export type ReadAloudBlock = typeof ReadAloudBlock.Type;

const ReadAloudMarkdown = Schema.String.check(Schema.isMaxLength(200_000));

export const ReadAloudPrepareInput = Schema.Struct({ markdown: ReadAloudMarkdown });
export type ReadAloudPrepareInput = typeof ReadAloudPrepareInput.Type;

export const ReadAloudPrepareResult = Schema.Struct({ blocks: Schema.Array(ReadAloudBlock) });
export type ReadAloudPrepareResult = typeof ReadAloudPrepareResult.Type;

export const ReadAloudSynthesizeInput = Schema.Struct({
  markdown: ReadAloudMarkdown,
  blockIndex: NonNegativeInt,
  /** Skip the audio cache and replace its entry. */
  regenerate: Schema.optionalKey(Schema.Boolean),
});
export type ReadAloudSynthesizeInput = typeof ReadAloudSynthesizeInput.Type;

/** `spokenStart`/`spokenEnd` are UTF-16 indexes into `spokenText`. */
export const ReadAloudWord = Schema.Struct({
  spokenStart: NonNegativeInt,
  spokenEnd: NonNegativeInt,
  startSeconds: Schema.Finite,
  endSeconds: Schema.Finite,
});
export type ReadAloudWord = typeof ReadAloudWord.Type;

export const ReadAloudSynthesizeResult = Schema.Struct({
  spokenText: Schema.String,
  /** A signed `/api/assets` path; resolve it against the environment's HTTP origin. */
  audioUrl: Schema.String,
  durationSeconds: Schema.Finite,
  words: Schema.Array(ReadAloudWord),
});
export type ReadAloudSynthesizeResult = typeof ReadAloudSynthesizeResult.Type;

export const ReadAloudErrorReason = Schema.Literals([
  "not-configured",
  "provider-failed",
  "rate-limited",
  "cleaner-failed",
]);
export type ReadAloudErrorReason = typeof ReadAloudErrorReason.Type;

export class ReadAloudError extends Schema.TaggedError<ReadAloudError>()("ReadAloudError", {
  reason: ReadAloudErrorReason,
  /** The text-to-speech provider's HTTP status, when it answered. */
  status: Schema.optional(Schema.Number),
}) {
  override get message(): string {
    switch (this.reason) {
      case "not-configured":
        return "Read aloud needs an ElevenLabs key and a Jev key.";
      case "rate-limited":
        return "ElevenLabs is rate limiting requests.";
      case "cleaner-failed":
        return "Could not prepare the reply for speech.";
      case "provider-failed":
        return this.status === undefined
          ? "ElevenLabs could not be reached."
          : `ElevenLabs failed with HTTP ${this.status}.`;
    }
  }
}
