import { CommandId, MessageId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import type { OrchestratorV2Shape } from "../orchestration-v2/Orchestrator.ts";
import type { ProjectionStoreV2Shape } from "../orchestration-v2/ProjectionStore.ts";

export type VoiceSend = {
  readonly messageId: string;
  readonly text: string;
  readonly mode: "auto" | "queue" | "steer";
};

// The same strict intents that clients use for a voice handoff.
const deliveryIntents = {
  auto: "auto_no_restart",
  queue: "queue_only",
  steer: "steer_only",
} as const;

/**
 * Sends a handoff the client can no longer send because the call ended. The socket binds the
 * thread and `authorized` rechecks the session that opened it. Both can lose access after hang-up.
 */
export function makeVoiceSender(
  orchestrator: Pick<OrchestratorV2Shape, "dispatch">,
  projections: Pick<ProjectionStoreV2Shape, "getThreadShell">,
  threadId: ThreadId,
  creationSource: "web" | "mobile",
  authorized: Effect.Effect<boolean>,
) {
  return ({ messageId, text, mode }: VoiceSend): Promise<"submitted" | "failed" | "unconfirmed"> =>
    Effect.runPromise(
      Effect.gen(function* () {
        if (!text.trim() || text.length > 8000) return "failed" as const;
        const shell = yield* projections.getThreadShell(threadId);
        if (
          !shell ||
          shell.deletedAt ||
          shell.archivedAt ||
          shell.runtimeMode !== "full-access" ||
          shell.interactionMode === "plan" ||
          !(yield* authorized)
        )
          return "failed" as const;
        return yield* orchestrator
          .dispatch({
            type: "message.dispatch",
            commandId: CommandId.make(`voice-send:${messageId}`),
            threadId,
            messageId: MessageId.make(messageId),
            text,
            attachments: [],
            deliveryIntent: deliveryIntents[mode],
            ...(mode === "queue" ? { explicitQueue: true as const } : {}),
            dispatchMode: { type: mode === "queue" ? "queue_after_active" : "start_immediately" },
            createdBy: "user",
            creationSource,
          })
          .pipe(
            Effect.as("submitted" as const),
            Effect.catch((error) =>
              Effect.succeed(
                error._tag === "OrchestratorCommandRejectedError"
                  ? ("failed" as const)
                  : ("unconfirmed" as const),
              ),
            ),
          );
      }).pipe(Effect.orElseSucceed(() => "failed" as const)),
    );
}
