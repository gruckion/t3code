import type { CallbackCommand } from "./callbackStore.ts";

export interface VoiceCallbacks {
  activeRun(): Promise<string | undefined>;
  command(input: CallbackCommand, runId?: string): unknown;
}

const actions = ["schedule", "update", "cancel", "list"];
export const callbackConditions = ["done", "blocked", "done_or_blocked", "milestone"];
export const voiceCallbackTool = {
  type: "function",
  name: "t3_callback",
  description:
    "Manage explicitly requested Live Voice calls for this thread. Schedule timers or conditions on the current run. For new work or a milestone, use send_to_agent with callback instead. Update or cancel by id from list. Never end the call.",
  inputSchema: {
    type: "object",
    properties: {
      action: { type: "string", enum: actions },
      id: { type: "string" },
      when: {
        type: "string",
        enum: [
          "delay",
          "after_hangup",
          "at",
          "done",
          "blocked",
          "done_or_blocked",
          "still_running",
        ],
      },
      seconds: {
        type: "integer",
        minimum: 1,
        description: "For delay, after_hangup or still_running.",
      },
      at: { type: "string", description: "ISO 8601 date and time with offset." },
      reason: { type: "string", description: "Short reason for the call." },
      summary: { type: "string", description: "Brief reminder to speak when answered." },
    },
    required: ["action"],
    additionalProperties: false,
  },
};

export function callbackHandoff(message: string, condition: string) {
  const instruction =
    condition === "milestone"
      ? "Once the requested milestone is verified, use t3_callback action trigger with the returned id and a short summary."
      : "T3 will call automatically on that condition.";
  return `${message}\n\nThe user requested a Live Voice callback. Use t3_callback action schedule with when=${condition} for this run and a short reason. ${instruction}`;
}

export function voiceCallbacks(bridge: VoiceCallbacks) {
  const timers = new Set<string>();
  let closed = false;
  return {
    async run(input: CallbackCommand, requestId: string) {
      const properties = voiceCallbackTool.inputSchema.properties;
      if (
        !actions.includes(input?.action) ||
        Object.keys(input).some((key) => !Object.hasOwn(properties, key)) ||
        (input.when !== undefined && !properties.when.enum.includes(input.when))
      ) {
        throw new Error("Invalid voice callback request.");
      }
      const runId = await bridge.activeRun();
      if (closed) return;
      const receipt = bridge.command({ ...input, requestId }, runId);
      if (
        (input.action === "schedule" || input.action === "update") &&
        receipt &&
        typeof receipt === "object" &&
        "id" in receipt &&
        typeof receipt.id === "string"
      ) {
        if ("when" in receipt && receipt.when === "after_hangup") timers.add(receipt.id);
        else timers.delete(receipt.id);
        return { receipt, event: { type: "callback", action: input.action, id: receipt.id } };
      }
      if (input.action === "cancel" && input.id) timers.delete(input.id);
      return { receipt };
    },
    close(onFailure: (id: string) => void) {
      closed = true;
      for (const id of timers) {
        try {
          bridge.command({ action: "hangup", id });
        } catch {
          onFailure(id);
        }
      }
      timers.clear();
    },
  };
}
