import { MessageId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ConversationMessage } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import type { ProjectionStoreV2Shape } from "../orchestration-v2/ProjectionStore.ts";
import { makeVoiceQuestions } from "./voiceQuestions.ts";

type Message = { id: string; text: string };
type Reply = Message & { streaming?: boolean; afterMessageIds?: string[] };
/** The final answer or proposed plan for one sent message. `id` is the reply's own ID. */
export type VoiceAnswer = Message & { messageId: string; type: "answer" | "plan" };
type Candidate = Omit<VoiceAnswer, "messageId"> & { final: boolean; at: DateTime.Utc };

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
  store: Pick<
    ProjectionStoreV2Shape,
    "getTimelinePage" | "getThreadShell" | "getMessagesById" | "getThreadRecords"
  >,
  threadId: ThreadId,
) {
  return {
    questions: makeVoiceQuestions(store, threadId),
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
    /** Returns only messages that already have a final answer or plan, however old they are. */
    async answers(messageIds: readonly string[]): Promise<VoiceAnswer[]> {
      const ids = [...new Set(messageIds)]
        .filter((id) => id.trim())
        .map((id) => MessageId.make(id));
      if (!ids.length) return [];
      const messages = await Effect.runPromise(store.getMessagesById(threadId, ids));
      const runIds = [...messages.values()].flatMap((message) =>
        message.runId && message.threadId === threadId && authoredByUser(message)
          ? [message.runId]
          : [],
      );
      if (!runIds.length) return [];
      const { runs, turnItems } = await Effect.runPromise(
        store.getThreadRecords(threadId, ["runs", "turnItems"], {
          runIds,
          turnItemRunIds: runIds,
          turnItemTypes: ["user_message", "assistant_message", "proposed_plan"],
        }),
      );
      return ids.flatMap((messageId) => {
        const runId = messages.get(messageId)?.runId;
        const items = turnItems.filter((item) => item.runId === runId && !item.parentItemId);
        const sent = items.find(
          (item) => item.type === "user_message" && item.messageId === messageId,
        );
        if (!runId || sent?.type !== "user_message" || sent.status !== "completed") return [];
        const replies = items.flatMap((item): Candidate[] => {
          if (item.type !== "assistant_message" && item.type !== "proposed_plan") return [];
          if (item.streaming || item.status !== "completed") return [];
          const at = item.completedAt ?? item.updatedAt;
          if (item.type === "proposed_plan")
            return item.markdown.trim()
              ? [{ type: "plan", id: item.planId, text: item.markdown, final: true, at }]
              : [];
          const progress = item.delivery || (item.phase && item.phase !== "final_answer");
          if (progress || item.commandRun || item.textOmitted || !item.text.trim()) return [];
          const final = item.phase === "final_answer";
          return [{ type: "answer", id: item.messageId, text: item.text, final, at }];
        });
        // Some providers never mark their last reply as final, so it counts once its run completes.
        const completed = runs.some((run) => run.id === runId && run.status === "completed");
        const steered =
          sent.inputIntent === "steer" || sent.inputIntent === "promoted_queued_to_steer";
        let answer =
          replies.find((reply) => reply.final) ?? (completed ? replies.at(-1) : undefined);
        if (steered) {
          // The reply in progress when a steer arrives can still end as the earlier message's
          // answer. Ordinals can tie across a steer, so compare times.
          const since = sent.startedAt ?? sent.updatedAt;
          const after = replies.filter((reply) => DateTime.isGreaterThanOrEqualTo(reply.at, since));
          answer =
            after.find((reply) => reply.type === "plan") ?? (completed ? after.at(-1) : undefined);
        }
        return answer ? [{ messageId, id: answer.id, text: answer.text, type: answer.type }] : [];
      });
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
