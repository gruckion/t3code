import { MessageId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import type { ProjectionStoreV2Shape } from "../orchestration-v2/ProjectionStore.ts";
import type { VoiceQueueEdit, makeVoiceQueueEditor } from "./voiceQueue.ts";

export const editVoiceTool = {
  type: "function",
  name: "edit_queued_voice_message",
  description:
    "Only when explicitly asked to revise a previous voice handoff, edit it in place. Supply its queuedRunId from send_to_agent and the full revised message. If the target is ambiguous ask which one. Never send a new message to replace it.",
  inputSchema: {
    type: "object",
    properties: { queuedRunId: { type: "string" }, message: { type: "string" } },
    required: ["queuedRunId", "message"],
    additionalProperties: false,
  },
};

// A receipt is valid only in the call that issued the original message ID.
// The model cannot choose a thread, original text, or message identity.
export function voiceReceipts(edit: ReturnType<typeof makeVoiceQueueEditor>) {
  const queued = new Map<string, Omit<VoiceQueueEdit, "text">>();
  return {
    remember(runId: string, messageId: string, originalText: string) {
      if (queued.has(runId) || !runId || runId.length > 1024) return false;
      queued.set(runId, { runId, messageId, originalText });
      return true;
    },
    async revise(runId: unknown, text: unknown) {
      const receipt = typeof runId === "string" ? queued.get(runId) : undefined;
      if (!receipt)
        return {
          success: false,
          text: "No matching queued handoff from this call. Ask which message was intended. Do not send a replacement.",
        };
      if (typeof text !== "string" || !text.trim() || text.length > 8000)
        return { success: false, text: "A complete replacement of 1–8000 characters is required." };
      const outcome = await edit({ ...receipt, text }).catch(() => "unconfirmed" as const);
      if (outcome === "edited") {
        queued.set(receipt.runId, { ...receipt, originalText: text });
        return { success: true, text: "Edited the queued message in place. Nothing new was sent." };
      }
      const reason = {
        changed: "It has already started, changed or left the queue.",
        denied: "Editing this message is not permitted.",
        unconfirmed: "T3 could not confirm the edit. Check the queue before retrying.",
      }[outcome];
      return { success: false, text: reason + " Do not send a replacement." };
    },
  };
}

type Delivery =
  | { delivery: "queued"; queuedRunId: string }
  | { delivery: "steered" | "started" | "submitted" | "failed" | "unconfirmed" };

// Older apps sent human-readable text without a delivery field. Never parse that prose or
// infer success from the latest turn. Read only the host-issued message in this socket's thread.
export function makeVoiceDeliveryLookup(
  projections: Pick<ProjectionStoreV2Shape, "getMessagesById" | "getThreadRecords">,
  threadId: ThreadId,
) {
  return (id: string): Promise<Delivery | undefined> =>
    Effect.runPromise(
      Effect.gen(function* () {
        const messageId = MessageId.make(id);
        const message = (yield* projections.getMessagesById(threadId, [messageId])).get(messageId);
        if (!message || message.threadId !== threadId || message.role !== "user") return;
        if (!message.runId) return { delivery: "submitted" } as const;
        const { runs, turnItems } = yield* projections.getThreadRecords(
          threadId,
          ["runs", "turnItems"],
          {
            runIds: [message.runId],
            turnItemRunIds: [message.runId],
            turnItemTypes: ["user_message"],
          },
        );
        const run = runs.find((candidate) => candidate.userMessageId === messageId);
        if (run) {
          switch (run.status) {
            case "queued":
              return { delivery: "queued", queuedRunId: run.id } as const;
            case "running":
            case "waiting":
            case "completed":
              return { delivery: "started" } as const;
            case "starting":
            case "preparing":
              return { delivery: "submitted" } as const;
            default:
              return { delivery: "failed" } as const;
          }
        }
        for (const item of turnItems) {
          if (
            item.type !== "user_message" ||
            item.messageId !== messageId ||
            (item.inputIntent !== "steer" && item.inputIntent !== "promoted_queued_to_steer")
          )
            continue;
          if (item.status === "completed" && item.providerTurnId !== null)
            return { delivery: "steered" } as const;
          if (
            item.status === "failed" ||
            item.status === "cancelled" ||
            item.status === "interrupted"
          )
            return { delivery: "failed" } as const;
        }
        return { delivery: "submitted" } as const;
      }).pipe(
        Effect.timeout("2 seconds"),
        Effect.orElseSucceed(() => undefined),
      ),
    );
}

// Status is data for the companion. Client prose must not contradict it or be repeated to the user.
export function voiceDeliveryResult(
  msg: { delivery?: unknown; ok?: unknown; queuedRunId?: unknown },
  messageId: string | undefined,
  lookup: ReturnType<typeof makeVoiceDeliveryLookup> | undefined,
  finish: (receipt: Delivery) => void,
) {
  if (msg.ok === true) {
    if (msg.delivery === "steered" || msg.delivery === "started")
      return finish({ delivery: msg.delivery });
    if (msg.delivery === "queued" && typeof msg.queuedRunId === "string" && msg.queuedRunId)
      return finish({ delivery: "queued", queuedRunId: msg.queuedRunId });
  } else if (msg.delivery === "failed") return finish({ delivery: "failed" });
  const fallback: Delivery =
    msg.ok === true && msg.delivery === "submitted"
      ? { delivery: "submitted" }
      : { delivery: "unconfirmed" };
  if (!lookup || !messageId) return finish(fallback);
  void lookup(messageId).then(
    (state) => finish(state ?? fallback),
    () => finish(fallback),
  );
}
