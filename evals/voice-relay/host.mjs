import * as NodeChildProcess from "node:child_process";
import * as NodeReadline from "node:readline";
import * as NodeURL from "node:url";
import { voiceDelegateModel } from "../../apps/server/src/speech/voiceInstructions.ts";
import { openVoiceHost } from "../../apps/server/src/speech/codexVoice.ts";

const { inspect, history, thread, replies, update, awaitingApproval, instructions } = JSON.parse(
  process.argv[2],
);
const { voiceInstructions } = await import(NodeURL.pathToFileURL(instructions).href);
// Keep the caller's own MCP servers out of the synthetic call. A failure here must stop the run.
const servers = JSON.parse(
  NodeChildProcess.execFileSync("codex", ["mcp", "list", "--json"], { encoding: "utf8" }),
).map(({ name }) => name);
// Cases with replies use the shipped readout tool. The others cover a call without one.
const saved = replies?.map((text, index) => ({ id: `reply-${index}`, text }));
const voiceThread = saved && {
  snapshot: async () => {
    console.log(JSON.stringify({ type: "snapshot" }));
    return {
      threadId: "synthetic",
      replies: saved,
      allReplies: saved,
      running: false,
      awaitingApproval,
    };
  },
  lookup: async () => undefined,
};
const sent = new Map();
let callback;
let acceptingHandoff = false;
const host = openVoiceHost(
  (event) => {
    if (event.tool === "send_to_agent" && event.messageId) sent.set(event.callId, event.messageId);
    // Distinguish a host hang-up during receipt processing from a later model tool call.
    if (event.tool === "end_call") console.log(JSON.stringify({ ...event, acceptingHandoff }));
    else console.log(JSON.stringify(event));
  },
  {
    model: voiceDelegateModel,
    timedCallback: true,
    callbacks: {
      activeRun: async () => "synthetic-run",
      command(command, runId) {
        if (command.action === "list") return { callbacks: callback ? [callback] : [] };
        if (
          command.action === "hangup" &&
          callback?.when === "after_hangup" &&
          command.id === callback.id
        )
          return callback;
        console.log(JSON.stringify({ type: "callback_command", command }));
        if (command.action === "schedule") {
          callback = { id: "synthetic-call", when: command.when, runId, status: "scheduled" };
        } else if (callback && command.id === callback.id && command.action === "update") {
          callback = { ...callback, when: command.when ?? callback.when };
        } else if (callback && command.id === callback.id && command.action === "cancel") {
          callback = { ...callback, status: "cancelled" };
        } else if (
          command.action === "trigger" &&
          callback?.when === "milestone" &&
          command.id === callback.id
        ) {
          callback = { ...callback, status: "ready" };
        } else {
          throw new Error("Unexpected synthetic callback command");
        }
        return callback;
      },
    },
    instructions: voiceInstructions(
      JSON.stringify({ title: "Private update feed" }),
      true,
      "Use current_thread to read this thread's status, messages and voice handoffs.",
    ),
    tools: { servers: [], disabledSkills: [], fingerprint: "", disabledAgentMcpServers: servers },
    ...(inspect
      ? {
          sourceRoot: NodeChildProcess.execFileSync("git", ["rev-parse", "--show-toplevel"], {
            encoding: "utf8",
          }).trim(),
        }
      : {}),
    editQueue: async () => "denied",
    initialItems: history,
    history: {
      append() {},
      recordActivity() {},
      restoreActivity: () => [],
      restore: () => [],
      lastHandoff: () => undefined,
      record(event) {
        if (event.type === "investigation" || event.type === "tool")
          console.log(JSON.stringify({ type: "diagnostic", event }));
      },
    },
    ...(voiceThread ? { voiceThread } : {}),
  },
  true,
);
const lines = NodeReadline.createInterface({ input: process.stdin });
lines.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.type === "source_closed") {
    host.close();
    console.log(JSON.stringify({ type: "source_closed" }));
    return;
  }
  if (message.tool === "send_to_agent" && message.ok && saved && update) {
    setTimeout(
      () => saved.push({ id: "fresh", text: update, afterMessageIds: [sent.get(message.callId)] }),
      3000,
    ).unref();
  }
  // The probe asks for thread text by tool, so the fixture stays in one place.
  acceptingHandoff = message.tool === "send_to_agent" && message.ok;
  host.receive(
    message.tool === "current_thread"
      ? JSON.stringify({ type: "result", callId: message.callId, ok: true, text: thread })
      : line,
  );
  acceptingHandoff = false;
});
lines.on("close", () => host.close());
