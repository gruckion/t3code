import type { SendVoiceMessage } from "@t3tools/client-runtime/live-voice";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { MessageId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Effect from "effect/Effect";

import { makeQueuedMessageMetadata } from "../../lib/commandMetadata";
import { appAtomRegistry } from "../../state/atom-registry";
import { readEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";

export function liveMessageSender(
  ref: ScopedThreadRef,
  runtimeMode: () => EnvironmentThreadShell["runtimeMode"] | undefined,
): SendVoiceMessage {
  return (text, voiceId, voiceMode = "auto") => {
    const mode = runtimeMode();
    if (!mode || !readEnvironmentScope(ref.environmentId, AuthOrchestrationOperateScope))
      throw new Error("No active thread");
    const metadata = makeQueuedMessageMetadata();
    return Effect.runPromise(
      threadEnvironment.sendVoiceMessage.run(appAtomRegistry, {
        environmentId: ref.environmentId,
        input: {
          threadId: ref.threadId,
          voiceMode,
          creationSource: "mobile",
          message: {
            messageId: MessageId.make(voiceId ?? metadata.messageId),
            role: "user",
            text,
            attachments: [],
          },
          runtimeMode: mode,
          interactionMode: "default",
          createdAt: metadata.createdAt,
        },
      }),
    );
  };
}
