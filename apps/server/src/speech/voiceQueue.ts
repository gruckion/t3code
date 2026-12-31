import { CommandId, MessageId, RunId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import { randomUuidV4 } from "@t3tools/provider-core/server/randomUuid";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { STALE_VOICE_HANDOFF, type OrchestratorV2Shape } from "../orchestration-v2/Orchestrator.ts";
import { ProjectionStoreThreadNotFoundError } from "../orchestration-v2/ProjectionStore.ts";

const threadMissing = Schema.is(ProjectionStoreThreadNotFoundError);

export type VoiceQueueEdit = {
  readonly runId: string;
  readonly messageId: string;
  readonly originalText: string;
  readonly text: string;
};

export type VoiceQueueEditResult = "edited" | "denied" | "changed" | "unconfirmed";

// The socket binds the thread and keeps the original handoff. The model supplies only replacement text.
export function makeVoiceQueueEditor(
  orchestrator: Pick<OrchestratorV2Shape, "dispatch">,
  threadId: ThreadId,
) {
  return async ({
    runId,
    messageId,
    originalText,
    text,
  }: VoiceQueueEdit): Promise<VoiceQueueEditResult> => {
    if (!runId || !messageId || !originalText.trim() || !text.trim() || text.length > 8000)
      return "denied";
    return Effect.runPromise(
      randomUuidV4.pipe(
        Effect.flatMap((id) =>
          orchestrator.dispatch({
            type: "queued-run.edit",
            commandId: CommandId.make(`voice-edit:${id}`),
            threadId,
            runId: RunId.make(runId),
            text,
            expectedVoiceMessage: { id: MessageId.make(messageId), text: originalText },
          }),
        ),
        Effect.match({
          onSuccess: () => "edited" as const,
          onFailure: (error): VoiceQueueEditResult => {
            if (error._tag === "OrchestratorCommandRejectedError") {
              return error.cause === STALE_VOICE_HANDOFF ? "changed" : "denied";
            }
            if (error._tag === "OrchestratorProjectionError" && threadMissing(error.cause))
              return "changed";
            return "unconfirmed";
          },
        }),
      ),
    );
  };
}
