import { OpenAiClient, OpenAiLanguageModel } from "@effect/ai-openai-compat";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import * as BlockClassifier from "./BlockClassifier.ts";
import { ClassifierSettings } from "./ClassifierSettings.ts";
import * as CodeNarrator from "./CodeNarrator.ts";
import * as HashClassifier from "./HashClassifier.ts";
import { NarrationDisabled } from "./Narration.ts";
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
    return yield* new NarrationDisabled();
  }),
};
const disabledCode = Layer.succeed(
  CodeNarrator.CodeNarrator,
  CodeNarrator.CodeNarrator.of(disabledNarration),
);

/**
 * Both narrators share a provider, but code transmission requires its own opt-in. Hash
 * classification needs only the classifier, so it runs without a narration provider.
 */
export const narratorLayer = (settings: ProviderSettings) => {
  const hashClassifier =
    settings.hashEnabled && settings.classifier
      ? HashClassifier.layer(settings.classifier)
      : HashClassifier.disabled;
  if (!settings.enabled)
    return Layer.mergeAll(
      Layer.succeed(TableNarrator.TableNarrator, TableNarrator.TableNarrator.of(disabledNarration)),
      disabledCode,
      BlockClassifier.disabled,
      hashClassifier,
    );
  return Layer.mergeAll(
    TableNarrator.layer,
    settings.codeEnabled ? CodeNarrator.layer : disabledCode,
    hashClassifier,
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
