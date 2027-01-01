import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeReadline from "node:readline";

import * as Effect from "effect/Effect";

import { callbackStore } from "../../apps/server/src/speech/callbackStore.ts";
import { openVoiceHost } from "../../apps/server/src/speech/codexVoice.ts";
import { voiceHistory } from "../../apps/server/src/speech/voiceHistory.ts";
import {
  voiceDelegateModel,
  voiceInstructions,
} from "../../apps/server/src/speech/voiceInstructions.ts";
import { makeVoiceSender } from "../../apps/server/src/speech/voiceSender.ts";

// The state directory outlives this process, so a second call sees only what the first one saved.
const { stateDir, agentReply, claim } = JSON.parse(process.argv[2]);
const AGENT_MS = 8000;
const thread = "synthetic";
const run = "synthetic-run";
const log = (event) => console.log(JSON.stringify(event));
const servers = JSON.parse(
  NodeChildProcess.execFileSync("codex", ["mcp", "list", "--json"], { encoding: "utf8" }),
).map(({ name }) => name);

const store = callbackStore(NodePath.join(stateDir, "voice-callbacks"));
const repliesFile = NodePath.join(stateDir, "replies.json");
const readReplies = () =>
  NodeFS.existsSync(repliesFile) ? JSON.parse(NodeFS.readFileSync(repliesFile, "utf8")) : [];
let agentRunning = false;

// Stands in for the coding agent, which runs outside the voice session in T3.
function startAgent({ message, messageId, callback }) {
  agentRunning = true;
  log({ type: "agent", status: "started" });
  const when = callback ? /when=(\w+)/.exec(message)?.[1] : undefined;
  const call = when && store.command(thread, { action: "schedule", when, reason: "Work" }, run);
  setTimeout(() => {
    NodeFS.writeFileSync(
      repliesFile,
      JSON.stringify([{ id: "fresh", text: agentReply, afterMessageIds: [messageId] }]),
    );
    if (when === "milestone")
      store.command(thread, { action: "trigger", id: call.id, summary: agentReply }, run);
    else store.signal(thread, run, "done", agentReply);
    agentRunning = false;
    log({ type: "agent", status: "completed" });
  }, AGENT_MS);
}

// The shipped sender, with a stand-in for the orchestrator it dispatches to.
const delivered = new Set();
const sendMessage = makeVoiceSender(
  {
    dispatch: (command) =>
      Effect.sync(() => {
        log({ type: "server_send", command });
        delivered.add(command.messageId);
        startAgent({
          message: command.text,
          messageId: command.messageId,
          callback: command.text.includes("t3_callback"),
        });
      }),
  },
  {
    getThreadShell: () =>
      Effect.succeed({ runtimeMode: "full-access", interactionMode: "default" }),
  },
  thread,
  "web",
  Effect.succeed(true),
);

const history = voiceHistory(stateDir, thread);
const sent = new Map();
const host = openVoiceHost(
  (event) => {
    if (event.tool === "send_to_agent") sent.set(event.callId, event);
    log(event);
  },
  {
    model: voiceDelegateModel,
    timedCallback: true,
    callbacks: {
      activeRun: async () => (agentRunning ? run : undefined),
      command(command, runId) {
        try {
          const receipt = store.command(thread, command, runId);
          if (command.action !== "list") log({ type: "callback_command", command, receipt });
          return receipt;
        } catch (error) {
          // The host hides the cause from the model. Keep it in the trace.
          log({ type: "callback_rejected", command, cause: error.message });
          throw error;
        }
      },
    },
    instructions: voiceInstructions(JSON.stringify({ title: "Voice panel" }), true),
    tools: { servers: [], disabledSkills: [], fingerprint: "", disabledAgentMcpServers: servers },
    editQueue: async () => "denied",
    sendMessage,
    lookupDelivery: async (id) => (delivered.has(id) ? { delivery: "started" } : undefined),
    onDetached: (finished) => {
      log({ type: "detached" });
      void finished.then(() => log({ type: "detached_finished" }));
    },
    initialItems: history.read(),
    pendingFindings: history.pendingFindings(),
    history: {
      ...history,
      record(event) {
        history.record(event);
        if (event.type !== "audio") log({ type: "diagnostic", event });
      },
    },
    voiceThread: {
      snapshot: async () => ({
        threadId: thread,
        replies: readReplies(),
        allReplies: readReplies(),
        running: agentRunning,
        awaitingApproval: false,
      }),
      lookup: async () => undefined,
      answers: async (messageIds) =>
        readReplies().flatMap(({ id, text, afterMessageIds }) =>
          messageIds
            .filter((messageId) => afterMessageIds.includes(messageId))
            .map((messageId) => ({ messageId, id, text, type: "answer" })),
        ),
      questions: async () => [],
    },
  },
  true,
);

// The phone polls the same list. Claiming checks that the callback can be delivered once.
let ready = false;
const poll = setInterval(() => {
  const [call] = store.due();
  if (!call || ready || claim) return;
  ready = true;
  log({ type: "callback_ready", call });
}, 250);
if (claim) log({ type: "claim", ok: store.claim(claim, "phone") });

const lines = NodeReadline.createInterface({ input: process.stdin });
lines.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.type === "source_closed") {
    host.close();
    log({ type: "source_closed" });
    return;
  }
  if (message.tool === "send_to_agent" && message.ok) {
    const event = sent.get(message.callId);
    delivered.add(event.messageId);
    startAgent(event);
    // The client sent the message, but the call dropped before it could tell the host.
    if (message.lost) return;
  }
  host.receive(line);
});
lines.on("close", () => {
  clearInterval(poll);
  host.close();
  // The probe has its evidence. Do not leave private research running.
  process.exit();
});
