import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as TextGeneration from "../../../textGeneration/TextGeneration.ts";
import { ChatModel, NarrationFailed } from "./Narration.ts";

/**
 * Narration through a provider sign-in, such as a Codex subscription, instead of an API key.
 * It reuses the free-form dictation cleanup call, whose answer arrives as `transcription`.
 */
export const layer = (
  textGeneration: TextGeneration.TextGeneration["Service"],
  fileSystem: FileSystem.FileSystem,
  modelSelection: ModelSelection,
) =>
  Layer.succeed(
    ChatModel,
    ChatModel.of({
      complete: Effect.fn("SubscriptionChatModel.complete")(
        function* (instructions: string, source: string) {
          // Providers run in a working directory; narration must not read a checkout.
          const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-read-aloud-" });
          const result = yield* textGeneration.generateTranscriptionPostProcessing({
            cwd,
            prompt: `${instructions}\n\nPut only the text to speak in the transcription field.\n\n<source>\n${source}\n</source>`,
            modelSelection,
          });
          const text = result.transcription.trim();
          return { text, finished: text !== "" };
        },
        Effect.scoped,
        Effect.mapError((cause) => new NarrationFailed({ reason: "provider", cause })),
      ),
    }),
  );
