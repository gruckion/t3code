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
