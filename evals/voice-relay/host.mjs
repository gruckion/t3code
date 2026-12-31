import * as NodeChildProcess from "node:child_process";
import * as NodeReadline from "node:readline";
import * as NodeURL from "node:url";
import { openVoiceHost } from "../../apps/server/src/speech/codexVoice.ts";

const { history, thread, replies, awaitingApproval, instructions } = JSON.parse(process.argv[2]);
const { voiceInstructions } = await import(NodeURL.pathToFileURL(instructions).href);
// Keep the caller's own MCP servers out of the synthetic call. A failure here must stop the run.
const servers = JSON.parse(
  NodeChildProcess.execFileSync("codex", ["mcp", "list", "--json"], { encoding: "utf8" }),
).map(({ name }) => name);
// Cases with replies use the shipped readout tool. The others cover a call without one.
const saved = replies?.map((text, index) => ({ id: `reply-${index}`, text }));
const voiceThread = saved && {
  snapshot: async () => ({
    threadId: "synthetic",
    replies: saved,
    allReplies: saved,
    running: false,
    awaitingApproval,
  }),
  lookup: async () => undefined,
};
const host = openVoiceHost(
  (event) => console.log(JSON.stringify(event)),
  {
    model: "gpt-6.3-astra",
    instructions: voiceInstructions(
      JSON.stringify({ title: "Private update feed" }),
      true,
      "Use current_thread to read this thread's status, messages and voice handoffs.",
    ),
    tools: { servers: [], disabledSkills: [], fingerprint: "", disabledAgentMcpServers: servers },
    initialItems: history,
    ...(voiceThread ? { voiceThread } : {}),
  },
  true,
);
const lines = NodeReadline.createInterface({ input: process.stdin });
lines.on("line", (line) => {
  const message = JSON.parse(line);
  // The probe asks for thread text by tool, so the fixture stays in one place.
  host.receive(
    message.tool === "current_thread"
      ? JSON.stringify({ type: "result", callId: message.callId, ok: true, text: thread })
      : line,
  );
});
lines.on("close", () => host.close());
