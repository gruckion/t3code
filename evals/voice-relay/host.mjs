import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";
import * as NodeReadline from "node:readline";
import * as NodeURL from "node:url";

const {
  source,
  legacy,
  inspect,
  history,
  thread,
  replies,
  update,
  awaitingApproval,
  instructions,
  missed,
  delivery = "started",
  confirmAfter,
  lookupSeconds,
  deliverySeconds = 1,
} = JSON.parse(process.argv[2]);
const log = (event) => console.log(JSON.stringify(event));
const root = NodeURL.fileURLToPath(new URL("../../", import.meta.url));
const git = (...args) =>
  NodeChildProcess.execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
// Product code comes from one git tree, never from files another process may be editing.
const blobs = new Map(
  git("ls-tree", "-r", source, "--", "apps/server/src", "packages")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [meta, path] = line.split("\t");
      return [path, meta.split(" ")[2]];
    }),
);
const pathOf = (url) =>
  url?.startsWith("file:") ? NodePath.relative(root, NodeURL.fileURLToPath(url)) : undefined;
const loaded = new Map();
const instructionsUrl = instructions && NodeURL.pathToFileURL(instructions).href;
NodeModule.registerHooks({
  resolve(specifier, context, next) {
    // The host imports the private assistant's instructions itself. Use the version under test there too.
    if (instructionsUrl && specifier.endsWith("/voiceInstructions.ts"))
      return { url: instructionsUrl, shortCircuit: true };
    if (specifier.startsWith(".") && context.parentURL) {
      const url = new URL(specifier, context.parentURL).href;
      if (blobs.has(pathOf(url))) return { url, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    const path = pathOf(url);
    if (!path || path.startsWith("evals/") || path.includes("node_modules"))
      return next(url, context);
    const blob = blobs.get(path);
    if (!blob) {
      if (url === instructionsUrl) return next(url, context);
      throw new Error(`${path} is not in ${source}`);
    }
    loaded.set(path, blob);
    return {
      format: path.endsWith(".json")
        ? "json"
        : path.endsWith(".ts")
          ? "module-typescript"
          : "module",
      source: git("cat-file", "blob", blob),
      shortCircuit: true,
    };
  },
});
// Codex's own stream shows which caller words the host received after it read a request.
const childProcess = NodeModule.createRequire(import.meta.url)("node:child_process");
const { spawn } = childProcess;
childProcess.spawn = (command, ...rest) => {
  const child = spawn(command, ...rest);
  if (command !== "codex") return child;
  let requested = false;
  NodeReadline.createInterface({ input: child.stdout }).on("line", (line) => {
    const { method, params } = JSON.parse(line);
    if (params?.item?.type === "handoff_request") requested = true;
    else if (
      requested &&
      method === "thread/realtime/transcript/delta" &&
      params.role === "user" &&
      params.delta.trim()
    )
      log({ type: "late_words", text: params.delta });
  });
  return child;
};
NodeModule.syncBuiltinESMExports();
const { voiceDelegateModel, voiceInstructions } =
  await import("../../apps/server/src/speech/voiceInstructions.ts");
const { openVoiceHost } = await import("../../apps/server/src/speech/codexVoice.ts");
const { createRealtimeSession } =
  await import("../../packages/client-runtime/src/live-voice/realtime.ts");
log({
  type: "source",
  files: Object.fromEntries([...loaded].filter(([path]) => /speech|live-voice/.test(path))),
  digest: NodeCrypto.createHash("sha256")
    .update(JSON.stringify([...loaded].sort()))
    .digest("hex"),
});
// Keep the caller's own MCP servers out of the synthetic call. A failure here must stop the run.
const servers = JSON.parse(
  NodeChildProcess.execFileSync("codex", ["mcp", "list", "--json"], { encoding: "utf8" }),
).map(({ name }) => name);
// Cases with replies use the shipped readout tool. The others cover a call without one.
const saved = replies?.map((text, index) => ({ id: `reply-${index}`, text }));
const voiceThread = saved && {
  snapshot: async () => {
    log({ type: "snapshot" });
    if (lookupSeconds) await new Promise((resolve) => setTimeout(resolve, lookupSeconds * 1000));
    return {
      threadId: "synthetic",
      replies: saved,
      allReplies: saved,
      running: false,
      awaitingApproval,
    };
  },
  lookup: async () => undefined,
  answers: async (messageIds) =>
    saved.flatMap(({ id, text, afterMessageIds = [] }) =>
      messageIds
        .filter((messageId) => afterMessageIds.includes(messageId))
        .map((messageId) => ({ messageId, id, text, type: "answer" })),
    ),
  questions: async () => [],
};
let callback;
const undelivered = missed ? [missed] : [];
let acceptingHandoff = false;
let sentAt;
let confirmed = false;
let socket;
const host = openVoiceHost(
  (event) => {
    // Distinguish a host hang-up during receipt processing from a later model tool call.
    log(event.tool === "end_call" ? { ...event, acceptingHandoff } : event);
    socket?.deliver(event);
  },
  {
    model: voiceDelegateModel,
    timedCallback: true,
    callbacks: {
      activeRun: async () => "synthetic-run",
      undelivered: {
        read: () => [...undelivered],
        offered(ids) {
          undelivered.length = 0;
          console.log(JSON.stringify({ type: "missed_offered", ids }));
        },
      },
      command(command, runId) {
        if (command.action === "list")
          return {
            callbacks: [
              ...(callback ? [callback] : []),
              ...(missed ? [{ ...missed, when: "milestone", status: "missed" }] : []),
            ],
          };
        if (
          command.action === "hangup" &&
          callback?.when === "after_hangup" &&
          command.id === callback.id
        ) {
          const armed = callback.status === "scheduled";
          log({
            type: "callback_state",
            id: callback.id,
            status: armed ? "armed" : callback.status,
          });
          return callback;
        }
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
        log({ type: "callback_state", id: callback.id, status: callback.status });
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
    ...(confirmAfter
      ? {
          lookupDelivery: async () => {
            if (performance.now() - sentAt < confirmAfter * 1000) return { delivery: "submitted" };
            if (!confirmed) log({ type: "receipt", delivery: "started" });
            confirmed = true;
            return { delivery: "started" };
          },
        }
      : {}),
    initialItems: history,
    history: {
      append() {},
      recordActivity() {},
      restoreActivity: () => [],
      restore: () => [],
      lastHandoff: () => undefined,
      page: () => ({ entries: [] }),
      record(event) {
        if (
          event.type === "investigation" ||
          event.type === "tool" ||
          event.result === "missed_callback_offered"
        )
          console.log(JSON.stringify({ type: "diagnostic", event }));
      },
    },
    ...(voiceThread ? { voiceThread } : {}),
  },
  true,
);
// The shipped client runs here. The probe owns only the media, as a phone's WebRTC stack would.
const calls = new Map();
globalThis.WebSocket = class {
  readyState = 0;
  constructor() {
    socket = this;
    queueMicrotask(() => {
      this.readyState = 1;
      this.onopen();
      this.deliver({
        type: "history",
        protocol: 2,
        delegationReceipts: true,
        // Clients forward the spoken request only to hosts that report this.
        workHistory: !legacy,
        playbackReceipts: true,
        items: [],
        activity: [],
      });
    });
  }
  deliver(event) {
    if (event.tool) calls.set(event.callId, event);
    queueMicrotask(() => {
      if (this.readyState === 1) this.onmessage({ data: JSON.stringify(event) });
    });
  }
  send(data) {
    const message = JSON.parse(data);
    const call = message.type === "result" ? calls.get(message.callId) : undefined;
    if (call?.tool === "send_to_agent")
      log({ type: "receipt", delivery: message.delivery ?? "unconfirmed" });
    if (message.type === "delegation_request") log(message);
    // Cases without replies supply their own thread text.
    if (call?.tool === "current_thread") message.text = thread ?? "";
    acceptingHandoff = call?.tool === "send_to_agent" && message.ok;
    host.receive(JSON.stringify(message));
    acceptingHandoff = false;
  }
  close() {
    if (this.readyState !== 1) return;
    this.readyState = 3;
    host.close();
    log({ type: "source_closed" });
  }
};
let phone;
const client = createRealtimeSession({
  threadKey: "synthetic:synthetic",
  url: async () => "ws://synthetic/",
  voiceCallbacks: true,
  onCallbackRequest: () => true,
  // The phone stops watching the thread for a passive reply callback.
  onCallbackScheduled: () => log({ type: "reply_watch_released" }),
  onListening: () => log({ type: "listening" }),
  connect: async (events) => {
    phone = events;
    return {
      offer: await offer.promise,
      answer: async (sdp) => log({ type: "peer_answer", sdp }),
      close: () => log({ type: "peer_closed" }),
      mute() {},
      silenceOutput() {},
      playReadyCue() {},
      // The shipped client decides when to play this. The probe does not mix it into the recording.
      playThinkingCue: () => log({ type: "thinking_cue" }),
      stopThinkingCue() {},
    };
  },
  send: async (_text, messageId) => {
    sentAt = performance.now();
    // Long enough for a claim or a hang-up that does not wait for the receipt to show.
    await new Promise((resolve) => setTimeout(resolve, deliverySeconds * 1000));
    if (saved && update && delivery !== "failed")
      setTimeout(
        () => saved.push({ id: "fresh", text: update, afterMessageIds: [messageId] }),
        3000,
      ).unref();
    return delivery;
  },
});
const offer = Promise.withResolvers();
void client.start({ running: false, replies: [] });
const lines = NodeReadline.createInterface({ input: process.stdin });
lines.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.type === "offer") offer.resolve(message.sdp);
  else if (message.type === "connected") phone.connected();
  else if (message.type === "data") phone.data(message.data);
});
lines.on("close", () => {
  client.stop();
  host.close();
  // The probe has its evidence. Do not leave private research running.
  process.exit();
});
