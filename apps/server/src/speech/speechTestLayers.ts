import * as NodeServices from "@effect/platform-node/NodeServices";
import * as SecretResolver from "@t3tools/secret-provider-core/server/SecretResolver";
import * as SecureRandom from "effect/crypto/SecureRandom";
import { EMPTY_SPEECH_SYNTHESIS_CATALOG } from "@t3tools/contracts/readAloud";
import * as TextGenerationOperations from "@t3tools/provider-core/server/textGenerationOperations";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as LocalSpeechSynthesis from "./LocalSpeechSynthesis.ts";

export const emptySecretResolver = SecretResolver.layer({
  drivers: [],
  secretProviders: Effect.succeed({}),
}).pipe(Layer.provide(NodeServices.layer), Layer.provide(SecureRandom.layerWebCrypto));

export const offlineGeneration = TextGenerationOperations.fromRunner("Test", ({ operation }) =>
  Effect.die(new Error("Unexpected text generation: " + operation)),
);

export const emptyLocalSpeech = Layer.succeed(
  LocalSpeechSynthesis.LocalSpeechSynthesis,
  LocalSpeechSynthesis.LocalSpeechSynthesis.of({
    catalog: Effect.succeed(EMPTY_SPEECH_SYNTHESIS_CATALOG),
    download: Effect.fn("SpeechTest.download")(() =>
      Effect.succeed(EMPTY_SPEECH_SYNTHESIS_CATALOG),
    ),
    cancel: Effect.fn("SpeechTest.cancel")(() => Effect.succeed(EMPTY_SPEECH_SYNTHESIS_CATALOG)),
    prepare: Effect.fn("SpeechTest.prepare")(() => Effect.void),
    link: Effect.fn("SpeechTest.link")(() => Effect.succeed(EMPTY_SPEECH_SYNTHESIS_CATALOG)),
    remove: Effect.fn("SpeechTest.remove")(() => Effect.succeed(EMPTY_SPEECH_SYNTHESIS_CATALOG)),
    stream: () => Stream.empty,
    wordTiming: Effect.undefined,
    align: Effect.fn("SpeechTest.align")(() => Effect.succeed([])),
  }),
);
