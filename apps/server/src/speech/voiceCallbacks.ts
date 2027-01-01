// oxlint-disable-next-line effecttsgo/node-builtin-import -- Also used by the standalone Node voice host.
import * as NodeCrypto from "node:crypto";
import type { CallbackCommand } from "./callbackStore.ts";

export interface VoiceCallbacks {
  activeRun(): Promise<string | undefined>;
  command(input: CallbackCommand, runId?: string): unknown;
}

const actions = ["schedule", "update", "cancel", "list", "trigger"];
export const callbackConditions = ["done", "blocked", "done_or_blocked", "milestone"];
export const keepCallOpen = {
  type: "boolean",
  description:
    "Only true if the user wants to stay on the line or hang up later. Work callbacks end the current call by default.",
};
export const voiceCallbackTool = {
  type: "function",
  name: "t3_callback",
  description:
    "Manage explicitly requested Live Voice calls for this thread. Schedule timers or conditions on the current run. For your own private research, schedule when=milestone before investigating, then trigger that id with a summary of verified findings. Use send_to_agent with callback only for requested main-thread work. Update or cancel by id from list. The host ends the call automatically after accepting private research unless keepCallOpen is true.",
  inputSchema: {
    type: "object",
    properties: {
      keepCallOpen,
      action: { type: "string", enum: actions },
      id: { type: "string" },
      when: {
        type: "string",
        description:
          "For an explicit request to hang up now and call back, use hang_up_and_call_back. It ends this call after scheduling and counts seconds from disconnect (default one). Use after_hangup if the user will hang up themselves. Delay counts from now.",
        enum: [
          "delay",
          "after_hangup",
          "hang_up_and_call_back",
          "at",
          "done",
          "blocked",
          "done_or_blocked",
          "still_running",
          "milestone",
        ],
      },
      seconds: {
        type: "integer",
        minimum: 1,
        description: "For delay, after_hangup, hang_up_and_call_back or still_running.",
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
  const researchRun = NodeCrypto.randomUUID();
  const research = new Map<string, string | undefined>();
  let closed = false;
  const finishing = new Set<string>();

  function isMilestone(
    call: unknown,
  ): call is { id: string; when: "milestone"; runId?: unknown; status?: unknown } {
    return (
      !!call &&
      typeof call === "object" &&
      "id" in call &&
      typeof call.id === "string" &&
      "when" in call &&
      call.when === "milestone"
    );
  }

  function milestones() {
    const list = bridge.command({ action: "list" });
    if (
      !list ||
      typeof list !== "object" ||
      !("callbacks" in list) ||
      !Array.isArray(list.callbacks)
    )
      throw new Error("Unable to verify private research callbacks.");
    const calls: readonly unknown[] = list.callbacks;
    return calls.filter(isMilestone);
  }

  // Another client can cancel, reschedule or deliver the callback while we investigate.
  function pendingResearch() {
    if (!research.size) return research;
    const pending = milestones().filter(
      (call) => call.runId === researchRun && call.status === "scheduled",
    );
    for (const id of research.keys())
      if (!pending.some((call) => call.id === id)) research.delete(id);
    return research;
  }
  return {
    async run(input: CallbackCommand, requestId: string, turnId?: string) {
      const properties = voiceCallbackTool.inputSchema.properties;
      if (
        !actions.includes(input?.action) ||
        Object.keys(input).some((key) => !Object.hasOwn(properties, key)) ||
        (input.when !== undefined && !properties.when.enum.includes(input.when))
      ) {
        throw new Error("Invalid voice callback request.");
      }
      if (input.action === "trigger") {
        const { summary } = input;
        let id = input.id;
        const pending = pendingResearch();
        // A private turn can finish its own sole request without repeating the receipt id.
        if (id === undefined && turnId) {
          const owned = [...pending.keys()].filter((key) => pending.get(key) === turnId);
          if (owned.length === 1) id = owned[0];
        }
        if (!id || !pending.has(id) || pending.get(id) !== turnId) {
          if (closed) return;
          throw new Error("This session has no such pending research callback.");
        }
        if (typeof summary !== "string" || !summary.trim())
          throw new Error("Missing research summary.");
        const receipt = bridge.command({ action: "trigger", id, summary, requestId }, researchRun);
        research.delete(id);
        return { receipt };
      }
      const privateTask = input.action === "schedule" && input.when === "milestone";
      // A request already in progress can reach its first tool after the caller hangs up.
      if (closed && !(privateTask && turnId && finishing.delete(turnId))) return;
      const runId = privateTask ? researchRun : await bridge.activeRun();
      if (closed && !privateTask) return;
      if (
        input.action === "update" &&
        input.when &&
        (input.when === "milestone" || milestones().some((call) => call.id === input.id))
      )
        throw new Error("Cancel and reschedule a milestone to change its condition.");
      const receipt = bridge.command({ ...input, requestId }, runId);
      if (
        (input.action === "schedule" || input.action === "update") &&
        receipt &&
        typeof receipt === "object" &&
        "id" in receipt &&
        typeof receipt.id === "string"
      ) {
        if (privateTask) {
          if (
            !isMilestone(receipt) ||
            receipt.runId !== researchRun ||
            receipt.status !== "scheduled"
          )
            throw new Error("Private research callback not scheduled.");
          research.set(receipt.id, turnId);
        }
        if ("when" in receipt && receipt.when === "after_hangup") timers.add(receipt.id);
        else timers.delete(receipt.id);
        return { receipt, event: { type: "callback", action: input.action, id: receipt.id } };
      }
      if (input.action === "cancel" && input.id) {
        timers.delete(input.id);
        research.delete(input.id);
      }
      return { receipt };
    },
    hasPendingResearch: () => pendingResearch().size > 0,
    abandonResearch() {
      for (const id of pendingResearch().keys()) {
        bridge.command({ action: "cancel", id }, researchRun);
        research.delete(id);
      }
    },
    close(onFailure: (id: string) => void, activeTurns: Iterable<string> = []) {
      closed = true;
      for (const turn of activeTurns) finishing.add(turn);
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
