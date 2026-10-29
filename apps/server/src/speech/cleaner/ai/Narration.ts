import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { LanguageModel } from "effect/ai";

export class NarrationFailed extends Schema.TaggedError<NarrationFailed>()("NarrationFailed", {
  reason: Schema.Literals([
    "provider",
    "incomplete",
    "placeholder",
    "classification",
    "hash-classification",
  ]),
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    return `Speech narration failed: ${this.reason}.`;
  }
}

/** No narration provider is configured; a rule that needs one keeps its input unchanged. */
export class NarrationDisabled extends Schema.TaggedError<NarrationDisabled>()(
  "NarrationDisabled",
  {},
) {
  override get message(): string {
    return "Speech narration is not configured.";
  }
}

/** Share completion/error handling; each narrator owns its instructions. */
export const makeNarrator = Effect.fnUntraced(function* (instructions: string) {
  const model = yield* LanguageModel.LanguageModel;
  return Effect.fn("Narration.generate")(function* (source: string) {
    const response = yield* model
      .generateText({
        prompt: [
          { role: "system", content: instructions },
          { role: "user", content: source },
        ],
      })
      .pipe(Effect.mapError((cause) => new NarrationFailed({ reason: "provider", cause })));
    if (response.finishReason !== "stop" || !response.text.trim())
      return yield* new NarrationFailed({ reason: "incomplete" });
    return response.text.trim();
  });
});
