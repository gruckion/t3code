import { OpenAiClient, OpenAiLanguageModel } from "@effect/ai-openai-compat";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import * as BlockClassifier from "./BlockClassifier.ts";
import { ClassifierSettings } from "./ClassifierSettings.ts";
import * as CodeNarrator from "./CodeNarrator.ts";
import * as HashClassifier from "./HashClassifier.ts";
import { NarrationFailed } from "./Narration.ts";
import * as TableNarrator from "./TableNarrator.ts";

export const ProviderSettings = Schema.Struct({
  classifier: Schema.optional(ClassifierSettings),
  enabled: Schema.Boolean,
  codeEnabled: Schema.Boolean,
  hashEnabled: Schema.optional(Schema.Boolean),
  apiKey: Schema.Redacted(Schema.String),
  apiUrl: Schema.String,
  model: Schema.String,
  reasoningEffort: Schema.optional(
    Schema.Literals(["none", "minimal", "low", "medium", "high", "xhigh", "max"]),
  ),
});
export type ProviderSettings = typeof ProviderSettings.Type;

const disabledNarration = {
  narrate: Effect.fn("Narration.generate")(function* () {
    return yield* new NarrationFailed({ reason: "disabled" });
  }),
};
const disabledCode = Layer.succeed(
  CodeNarrator.CodeNarrator,
  CodeNarrator.CodeNarrator.of(disabledNarration),
);

/** Both narrators share a provider, but code transmission requires its own opt-in. */
export const narratorLayer = (settings: ProviderSettings) => {
  if (!settings.enabled)
    return Layer.mergeAll(
      Layer.succeed(TableNarrator.TableNarrator, TableNarrator.TableNarrator.of(disabledNarration)),
      disabledCode,
      BlockClassifier.disabled,
      HashClassifier.disabled,
    );
  return Layer.mergeAll(
    TableNarrator.layer,
    settings.codeEnabled ? CodeNarrator.layer : disabledCode,
    settings.hashEnabled && settings.classifier
      ? HashClassifier.layer(settings.classifier)
      : HashClassifier.disabled,
    !settings.codeEnabled
      ? BlockClassifier.disabled
      : settings.classifier
        ? BlockClassifier.layer(settings.classifier)
        : BlockClassifier.verbatim,
  ).pipe(
    Layer.provide(
      OpenAiLanguageModel.layer({
        model: settings.model,
        config:
          settings.reasoningEffort === undefined
            ? {}
            : { reasoning_effort: settings.reasoningEffort },
      }).pipe(
        Layer.provide(OpenAiClient.layer({ apiKey: settings.apiKey, apiUrl: settings.apiUrl })),
      ),
    ),
  );
};
