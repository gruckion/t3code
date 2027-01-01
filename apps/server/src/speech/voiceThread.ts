import { MessageId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ConversationMessage } from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";
import type { ProjectionStoreV2Shape } from "../orchestration-v2/ProjectionStore.ts";

type Message = { id: string; text: string };
type Reply = Message & { streaming?: boolean; afterMessageIds?: string[] };

// Agent instructions, background wakes and scheduled work may also appear in the user role.
function authoredByUser(
  item: Pick<
    OrchestrationV2ConversationMessage,
    | "createdBy"
    | "scheduledTaskId"
    | "senderThreadId"
    | "linkedSender"
    | "idleCompaction"
    | "workflowScript"
  >,
) {
  return (
    item.createdBy === "user" &&
    !item.scheduledTaskId &&
    !item.senderThreadId &&
    !item.linkedSender &&
    !item.idleCompaction &&
    !item.workflowScript
  );
}

// Only the authenticated socket supplies the thread. Never follow a thread ID from speech or a tool.
export function makeVoiceThread(
  store: Pick<ProjectionStoreV2Shape, "getTimelinePage" | "getThreadShell" | "getMessagesById">,
  threadId: ThreadId,
) {
  return {
    async snapshot() {
      const shell = await Effect.runPromise(store.getThreadShell(threadId));
      if (!shell || shell.id !== threadId || shell.deletedAt)
        throw new Error("Voice thread unavailable.");
      const page = await Effect.runPromise(
        store.getTimelinePage(threadId, {
          view: "messages",
          beforePosition: Number.POSITIVE_INFINITY,
          limit: 40,
        }),
      );
      const replies: Reply[] = [];
      const allReplies: Reply[] = [];
      // The issued message ID is the cursor, even if the reply predates the receipt.
      // Queued runs can appear before an unrelated running turn finishes.
      const preceding = new Map<string, string[]>();
      let lastUser: (Message & { replyIndex: number }) | undefined;
      for (const { item, visibility, sourceThreadId } of page.items) {
        if (
          visibility !== "local" ||
          sourceThreadId !== threadId ||
          item.threadId !== threadId ||
          item.parentItemId
        )
          continue;
        if (item.type === "user_message" && authoredByUser(item)) {
          if (item.runId && item.status === "completed") {
            const ids = preceding.get(item.runId) ?? [];
            ids.push(item.messageId);
            preceding.set(item.runId, ids);
          }
          lastUser = item.textOmitted
            ? undefined
            : { id: item.messageId, text: item.text, replyIndex: allReplies.length };
          continue;
        }
        if (item.type !== "assistant_message" && item.type !== "proposed_plan") continue;
        if (item.type === "assistant_message" && (item.textOmitted || item.commandRun)) continue;
        if (!item.streaming && item.status !== "completed") continue;
        const text = item.type === "proposed_plan" ? item.markdown : item.text;
        if (!text.trim()) continue;
        const afterMessageIds = item.runId ? preceding.get(item.runId) : undefined;
        if (afterMessageIds && item.runId) preceding.delete(item.runId);
        const reply = {
          ...(afterMessageIds ? { afterMessageIds } : {}),
          id: item.type === "proposed_plan" ? item.planId : item.messageId,
          text,
          streaming: item.streaming,
        };
        allReplies.push(reply);
        if (
          item.type === "proposed_plan" ||
          (!item.delivery && (!item.phase || item.phase === "final_answer"))
        )
          replies.push(reply);
      }
      const request = shell.pendingRuntimeRequest;
      return {
        threadId,
        replies,
        allReplies,
        ...(lastUser ? { lastUser } : {}),
        running: Boolean(shell.activeRunId || shell.activityRunStatus),
        awaitingApproval:
          shell.hasActionableProposedPlan ||
          Boolean(
            request &&
            request.blocking !== false &&
            request.kind !== "user_input" &&
            request.kind !== "dynamic_tool_call" &&
            request.kind !== "auth_refresh",
          ),
      };
    },
    async lookup(messageId: string): Promise<Message | undefined> {
      if (!messageId.trim()) return;
      const id = MessageId.make(messageId);
      const saved = (await Effect.runPromise(store.getMessagesById(threadId, [id]))).get(id);
      if (
        saved &&
        saved.id === id &&
        saved.threadId === threadId &&
        saved.role === "user" &&
        authoredByUser(saved)
      ) {
        return { id, text: saved.text };
      }
    },
  };
}
