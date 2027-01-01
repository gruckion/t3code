import { offlineGeneration } from "../../speechTestLayers.ts";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as HttpClient from "effect/http/HttpClient";
import { vi } from "vite-plus/test";

import * as TextGeneration from "../../../textGeneration/TextGeneration.ts";
import * as SpeechCleaner from "../engine/SpeechCleaner.ts";
import * as SpeechCleanerLive from "../SpeechCleanerLive.ts";
import * as SubscriptionChatModel from "./SubscriptionChatModel.ts";

const modelSelection = { instanceId: ProviderInstanceId.make("codex"), model: "gpt-6-luna" };

it.effect("tables are narrated through the provider sign-in when no API key is set", () =>
  Effect.gen(function* () {
    const generate = vi.fn(
      (_input: { readonly prompt: string; readonly modelSelection: typeof modelSelection }) =>
        Effect.succeed({ transcription: " Numbers is on, and hashes is on. " }),
    );
    const result = yield* Effect.gen(function* () {
      const textGeneration = yield* TextGeneration.TextGeneration;
      const fileSystem = yield* FileSystem.FileSystem;
      return yield* SpeechCleaner.SpeechCleaner.use((cleaner) =>
        cleaner.replace("| Rule | Status |\n| --- | --- |\n| Numbers | On |\n| Hashes | On |"),
      ).pipe(
        Effect.provide(
          SpeechCleanerLive.layer(
            {
              enabled: true,
              codeEnabled: true,
              apiKey: Redacted.make(""),
              apiUrl: "",
              model: "",
            },
            undefined,
            [],
            SubscriptionChatModel.layer(textGeneration, fileSystem, modelSelection),
          ).pipe(
            Layer.provide(
              Layer.succeed(
                HttpClient.HttpClient,
                HttpClient.make(() => Effect.die("A subscription narrator must not call an API")),
              ),
            ),
          ),
        ),
      );
    }).pipe(
      Effect.provide(
        Layer.merge(
          Layer.succeed(TextGeneration.TextGeneration, {
            ...offlineGeneration,
            generateTranscriptionPostProcessing: generate,
          }),
          NodeServices.layer,
        ),
      ),
    );
    expect(result.text).toBe("Numbers is on, and hashes is on.");
    expect(result.narrated).toEqual(["markdown-tables"]);
    const call = generate.mock.calls[0]?.[0];
    expect(call?.modelSelection).toEqual(modelSelection);
    expect(call?.prompt).toContain("| Numbers | On |");
  }),
);
