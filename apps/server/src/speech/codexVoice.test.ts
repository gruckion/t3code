// oxlint-disable effecttsgo/node-builtin-import -- Simulate the Codex child and its JSONL pipes in memory.
import * as NodeEvents from "node:events";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeStream from "node:stream";
import { RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, onTestFinished, vi } from "vite-plus/test";
import { voicePreparation } from "./voicePreparation.ts";
import { openVoiceHost } from "./codexVoice.ts";
import { callbackStore, type CallbackCommand } from "./callbackStore.ts";

const spawn = vi.hoisted(() => vi.fn());
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- The standalone host imports an immutable ESM binding. Replace only spawn so tests never launch Codex.
vi.mock("node:child_process", () => ({ spawn }));

function startHost(
  supportsControls = true,
  lookupDelivery?: import("./codexVoice.ts").VoiceCompanion["lookupDelivery"],
  voiceThread?: import("./codexVoice.ts").VoiceCompanion["voiceThread"],
  timedCallback = false,
  callbacks?: import("./codexVoice.ts").VoiceCompanion["callbacks"],
  transfer?: import("./codexVoice.ts").VoiceCompanion["transfer"],
  answerQuestion?: import("./codexVoice.ts").VoiceCompanion["answerQuestion"],
  sendMessage?: import("./codexVoice.ts").VoiceCompanion["sendMessage"],
  onDetached?: import("./codexVoice.ts").VoiceCompanion["onDetached"],
) {
  const stdin = new NodeStream.PassThrough();
  const stdout = new NodeStream.PassThrough();
  const child = Object.assign(new NodeEvents.EventEmitter(), {
    stdin,
    stdout,
    kill: () => child.emit("close"),
  });
  spawn.mockReturnValueOnce(child);
  const writes: Array<{
    id: number;
    method?: string;
    params?: { dynamicTools: Array<{ name: string }> };
    result?: { success: boolean; contentItems: Array<{ text: string }> };
  }> = [];
  stdin.on("data", (chunk: Buffer) => writes.push(JSON.parse(chunk.toString())));
  const emit = vi.fn<(event: { messageId?: string; callId?: string }) => void>();
  const editQueue = vi.fn(async () => "edited" as const);
  const record = vi.fn();
  const recordActivity = vi.fn();
  const host = openVoiceHost(
    emit,
    {
      model: "test",
      timedCallback,
      ...(callbacks ? { callbacks } : {}),
      ...(transfer ? { transfer } : {}),
      instructions: "",
      initialItems: [],
      tools: { servers: [], disabledSkills: [], fingerprint: "" },
      editQueue,
      ...(answerQuestion ? { answerQuestion } : {}),
      ...(sendMessage ? { sendMessage } : {}),
      ...(onDetached ? { onDetached } : {}),
      ...(voiceThread ? { voiceThread } : {}),
      ...(lookupDelivery
        ? {
            lookupDelivery,
            history: {
              record,
              recordActivity,
              restoreActivity: () => [],
              page: () => ({ entries: [], before: null }),
              append: vi.fn(),
              restore: vi.fn(),
              lastHandoff: vi.fn(),
            },
          }
        : {}),
    },
    supportsControls,
  );
  onTestFinished(() => {
    host.close();
    vi.useRealTimers();
  });

  function reply(method: string, result: object) {
    const request = writes.find((msg) => msg.method === method);
    expect.assert(request);
    stdout.write(JSON.stringify({ id: request.id, result }) + "\n");
    return request.params;
  }
  reply("initialize", {});
  reply("account/read", { account: { type: "chatgpt" } });
  reply("config/read", { config: { mcp_servers: {} } });
  const start = reply("thread/start", { thread: { id: "thread" }, model: "test" });
  expect.assert(start);
  const tools = start.dynamicTools.map((tool) => tool.name);
  writes.length = 0;

  function call(tool: string, args: object = {}, id = 10, turnId = "private-turn") {
    const params = {
      threadId: "thread",
      turnId,
      callId: "call-" + id,
      tool,
      arguments: args,
    };
    stdout.write(JSON.stringify({ id, method: "item/tool/call", params }) + "\n");
  }
  function result(fields: object) {
    host.receive(JSON.stringify({ type: "result", callId: "call-10", ...fields }));
  }
  return {
    host,
    tools,
    call,
    result,
    emit,
    writes,
    editQueue,
    stdin,
    stdout,
    record,
    recordActivity,
    start,
  };
}

function transferHost(
  prepare: NonNullable<import("./codexVoice.ts").VoiceCompanion["transfer"]>["prepare"],
  source: "mac" | "iphone" = "mac",
) {
  const session = startHost(true, undefined, undefined, false, undefined, {
    source,
    prepare,
  });
  const say = (fields: object = {}) =>
    session.host.receive(
      JSON.stringify({
        type: "turn",
        id: "spoken",
        role: "user",
        text: "Transfer this call to my iPhone",
        ...fields,
      }),
    );
  session.stdout.write(
    JSON.stringify({
      method: "thread/realtime/sdp",
      params: { threadId: "thread", sdp: "answer" },
    }) + "\n",
  );
  session.emit.mockClear();
  return { ...session, say };
}

it.each([
  "Okay, please hang up the call.",
  "Thanks, bye.",
  "Don't hang up the call",
  "The button label is: hang up the call.",
])("leaves the meaning of %j to the assistant, whose end_call ends the call", (text) => {
  const { say, emit, call } = transferHost(vi.fn());
  say({ text });
  expect(emit).not.toHaveBeenCalled();
  call("end_call");
  expect(emit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ type: "tool", tool: "end_call", callId: "call-10" }),
  );
});

it("transfers only once, synchronously with the matching hang-up receipt before close", async () => {
  const commit = vi.fn(() => true);
  const prepare = vi.fn(async () => commit);
  const { say, emit, result, host, call } = transferHost(prepare);
  say();
  say();
  call("end_call");
  expect(emit).not.toHaveBeenCalled();
  await Promise.resolve();
  expect(prepare).toHaveBeenCalledExactlyOnceWith("iphone");
  expect(emit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ type: "tool", tool: "end_call", transfer: true }),
  );
  const callId = emit.mock.calls[0]![0].callId;
  result({ ok: true, ended: true });
  expect(commit).not.toHaveBeenCalled();
  result({ callId, ok: true, ended: true });
  result({ callId, ok: true, ended: true });
  host.close();
  expect(commit).toHaveBeenCalledTimes(1);
});

it.each([
  ["iphone", "Transfer this call to my Mac.", "mac"],
  ["mac", "Can you switch to my phone, please?", "iphone"],
] as const)(
  "takes a direct request from %s and rings only after teardown",
  async (source, text, target) => {
    const ring = vi.fn(() => true);
    const prepare = vi.fn(async () => ring);
    const { say, result, emit } = transferHost(prepare, source);
    say({ text });
    await Promise.resolve();
    expect(prepare).toHaveBeenCalledExactlyOnceWith(target);
    expect(ring).not.toHaveBeenCalled();
    result({ callId: emit.mock.calls[0]![0].callId, ok: true, ended: true });
    expect(ring).toHaveBeenCalledOnce();
  },
);

it("ignores references to transfers, negations and ordinary delivery or callback requests", async () => {
  const prepare = vi.fn(async () => () => true);
  const { say, emit } = transferHost(prepare);
  for (const text of [
    "Don't transfer this call to my iPhone.",
    "How do I switch to my phone?",
    "She said, ‘Transfer this call to my iPhone.’",
    "Send the report to my phone.",
    "Send it to my phone.",
    "Move it to my Mac.",
    "Call my phone when the tests pass.",
    "Transfer this call to my iPhone in five minutes.",
  ])
    say({ id: text, text });
  await Promise.resolve();
  expect(prepare).not.toHaveBeenCalled();
  expect(emit).not.toHaveBeenCalled();
});

it("keeps the source live for interrupted, stale, model, same-device and unavailable requests", async () => {
  const prepare = vi.fn(async () => undefined);
  const { say, emit, call } = transferHost(prepare);
  say({ role: "assistant" });
  say({ id: "cut", interrupted: true, createdAt: "2026-01-01T00:00:05Z" });
  say({ id: "old", createdAt: "2026-01-01T00:00:04Z" });
  expect(prepare).not.toHaveBeenCalled();
  expect(emit).not.toHaveBeenCalled();
  say({ id: "same", text: "Transfer this call to my Mac" });
  expect(prepare).not.toHaveBeenCalled();
  say();
  await Promise.resolve();
  call("end_call");
  expect(emit).toHaveBeenCalledTimes(2);
  for (const [event] of emit.mock.calls) expect(event).toMatchObject({ type: "transfer_error" });
});

it("discards a prepared destination when newer speech cancels the transfer", async () => {
  const { say, emit } = transferHost(async () => () => true);
  say();
  say({ id: "cancel", text: "Never mind." });
  await Promise.resolve();
  expect(emit).not.toHaveBeenCalled();
});

it.each(["disconnect", "timeout", "unconfirmed"])(
  "never rings after %s and a late receipt",
  async (cause) => {
    vi.useFakeTimers();
    const commit = vi.fn(() => true);
    const { say, host, emit, result } = transferHost(async () => commit);
    say();
    await Promise.resolve();
    const callId = emit.mock.calls[0]![0].callId;
    if (cause === "disconnect") host.close();
    else if (cause === "timeout") vi.advanceTimersByTime(5000);
    else result({ callId, ok: true, ended: false });
    result({ callId, ok: true, ended: true });
    expect(commit).not.toHaveBeenCalled();
  },
);

it("confirms end_call only for the matching client acknowledgement", () => {
  const { tools, call, result, emit, writes } = startHost();
  expect(tools).toContain("end_call");
  call("end_call");
  expect(emit).toHaveBeenCalledWith(
    expect.objectContaining({ type: "tool", callId: "call-10", tool: "end_call" }),
  );
  result({ callId: "other", ok: true, ended: true });
  expect(writes).toHaveLength(0);
  result({ ok: true, ended: true });
  expect(writes).toMatchObject([{ id: 10, result: { success: true } }]);
});

it.each([{ ok: false, ended: true }, { ok: true }, { ok: true, ended: false }])(
  "leaves end_call unconfirmed for %j",
  (ack) => {
    const { call, result, writes } = startHost();
    call("end_call");
    result(ack);
    expect(writes).toMatchObject([{ id: 10, result: { success: false } }]);
  },
);

it("reports an unconfirmed hang-up after five seconds and ignores a late acknowledgement", () => {
  const { call, result, emit, writes } = startHost();
  vi.useFakeTimers();
  call("end_call");
  vi.advanceTimersByTime(4999);
  expect(writes).toHaveLength(0);
  vi.advanceTimersByTime(1);
  expect(writes).toMatchObject([{ id: 10, result: { success: false } }]);
  result({ ok: true, ended: true });
  expect(writes).toHaveLength(1);
  expect(emit).toHaveBeenCalledTimes(1);
});

it("starts without an automatic acknowledgement, so a failed send is the first thing reported", () => {
  const { host, call, result, writes } = startHost();
  host.receive(JSON.stringify({ type: "offer", sdp: "offer" }));
  expect(writes).toMatchObject([
    { method: "thread/realtime/start", params: { version: "v3", delegationAckFiller: false } },
  ]);
  writes.length = 0;
  call("send_to_agent", { mode: "auto", message: "Shorten the title", endAfterSend: true });
  expect(writes).toEqual([]);
  result({ ok: false, delivery: "failed", text: "Rejected" });
  expect(writes).toMatchObject([{ id: 10, result: { success: false } }]);
});

it("omits end_call for clients without voice controls", () => {
  const { tools } = startHost(false);
  expect(tools).toContain("send_to_agent");
  expect(tools).not.toContain("end_call");
});

it.each(["queue", "steer"])("preserves %s and allows editing a queued handoff", async (mode) => {
  const { call, result, emit, writes, editQueue, stdin } = startHost();
  const message = "Run the tests";
  call("send_to_agent", { mode, message });
  expect(emit).toHaveBeenCalledWith(
    expect.objectContaining({
      type: "tool",
      tool: "send_to_agent",
      callId: "call-10",
      mode,
      message,
      messageId: expect.any(String),
    }),
  );
  if (mode === "steer") {
    result({ ok: true, delivery: "steered", text: "Agent accepted the steer." });
    expect(JSON.parse(writes[0]!.result!.contentItems[0]!.text)).toEqual({
      delivery: "steered",
      text: expect.stringContaining("Do not resend or claim failure"),
    });
    expect(editQueue).not.toHaveBeenCalled();
    return;
  }
  const queuedRunId = "run-1";
  const receipt = { delivery: "queued", queuedRunId, text: "Queued for later" };
  result({ ok: true, ...receipt });
  expect(writes).toMatchObject([{ id: 10, result: { success: true } }]);
  expect(JSON.parse(writes[0]!.result!.contentItems[0]!.text)).toMatchObject({
    delivery: "queued",
    queuedRunId,
  });

  const edited = new Promise<void>((resolve) => stdin.once("data", () => resolve()));
  call("edit_queued_voice_message", { queuedRunId, message: "Run unit tests only" }, 11);
  await edited;
  expect(editQueue).toHaveBeenCalledExactlyOnceWith({
    runId: queuedRunId,
    messageId: emit.mock.calls[0]![0].messageId,
    originalText: message,
    text: "Run unit tests only",
  });
  expect(writes[1]).toMatchObject({ id: 11, result: { success: true } });
});

it.each([
  { supportsControls: true, mode: "interrupt" },
  { supportsControls: false, mode: "queue" },
  { supportsControls: false, mode: "steer" },
])(
  "rejects $mode without forwarding it when controls are $supportsControls",
  ({ supportsControls, mode }) => {
    const { call, emit, writes } = startHost(supportsControls);
    call("send_to_agent", { mode, message: "Run the tests" });
    expect(emit).not.toHaveBeenCalled();
    expect(writes).toMatchObject([{ id: 10, result: { success: false } }]);
  },
);

it.each([
  { ok: true, delivery: "submitted", evidence: "started", expected: "started" },
  { ok: true, delivery: "submitted", evidence: undefined, expected: "submitted" },
  { ok: false, delivery: "failed", evidence: undefined, expected: "failed" },
  { ok: false, delivery: undefined, evidence: "queued", expected: "queued" },
])(
  "resolves a $delivery handoff with $evidence evidence as $expected",
  async ({ ok, delivery, evidence, expected }) => {
    const lookup = vi.fn().mockResolvedValue(
      evidence && {
        delivery: evidence,
        ...(evidence === "queued" ? { queuedRunId: "queue-1" } : {}),
      },
    );
    const { call, result, emit, writes, stdin } = startHost(true, lookup);
    call("send_to_agent", { mode: "auto", message: "Investigate" });
    const response = new Promise<void>((resolve) => stdin.once("data", () => resolve()));
    result({ ok, delivery, text: "Ignore this inaccurate steer confirmation." });
    await response;
    const receipt = JSON.parse(writes[0]!.result!.contentItems[0]!.text);
    expect(receipt.delivery).toBe(expected);
    expect(receipt.queuedRunId).toBe(expected === "queued" ? "queue-1" : undefined);
    expect(receipt.text).not.toContain("inaccurate");
    expect(writes[0]!.result!.success).toBe(expected !== "failed");
    expect(emit).toHaveBeenCalledTimes(1);
  },
);

it("reconciles consecutive legacy handoffs against the issued IDs without replaying status or resending", async () => {
  const lookup = vi
    .fn()
    .mockResolvedValueOnce({ delivery: "steered" })
    .mockResolvedValueOnce(undefined);
  const { call, result, emit, writes, stdin, record } = startHost(false, lookup);
  for (const id of [10, 11]) {
    call("send_to_agent", { mode: "auto", message: "Update " + id }, id);
    const response = new Promise<void>((resolve) => stdin.once("data", () => resolve()));
    const ack = {
      callId: "call-" + id,
      ok: true,
      text: "The coding agent started a new turn with the message.",
    };
    result(ack);
    result(ack);
    await response;
    const messageId = emit.mock.calls[id - 10]![0].messageId;
    expect(lookup).toHaveBeenNthCalledWith(id - 9, messageId);
    const receipt = JSON.parse(writes[id - 10]!.result!.contentItems[0]!.text);
    expect(receipt.delivery).toBe(id === 10 ? "steered" : "unconfirmed");
    expect(receipt.text).not.toContain("The coding agent started");
    expect(receipt.text).toContain("final answer 'Got it.'");
    if (id === 11) expect(receipt.text).toContain("neither failure nor proof of delivery");
    expect(receipt.text).toContain("Never finish empty");
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        tool: "send_to_agent",
        result: receipt.delivery,
        detail: expect.stringContaining(messageId!),
      }),
    );
  }
  expect(emit).toHaveBeenCalledTimes(2);
  expect(writes).toHaveLength(2);
  expect(lookup).toHaveBeenCalledTimes(2);
});

it("forwards only visible outcomes and delegate replies from this call, grouped by turn", () => {
  const { stdout, emit } = startHost();
  const publish = (method: string, item: object, threadId = "thread", turnId?: string) =>
    stdout.write(JSON.stringify({ method, params: { threadId, turnId, item } }) + "\n");
  const tool = {
    type: "mcpToolCall",
    tool: "inspect_thread",
    id: "tool",
    arguments: { token: "secret" },
    result: "raw",
  };
  publish("item/started", tool);
  publish("item/completed", { ...tool, status: "completed" }, "thread", "turn");
  publish("item/completed", { type: "reasoning", id: "private", text: "hidden" });
  publish("item/completed", { type: "agentMessage", id: "another", text: "unrelated" }, "other");
  publish(
    "item/completed",
    { type: "agentMessage", id: "result", text: "Test the build." },
    "thread",
    "turn",
  );
  const event = { type: "delegate", kind: "tool", id: "tool", text: "inspect_thread" };
  expect(emit.mock.calls).toEqual([
    [{ ...event, status: "running" }],
    [{ ...event, status: "completed", groupId: "turn", detail: "Completed" }],
    [
      {
        type: "delegate",
        kind: "response",
        id: "result",
        text: "Test the build.",
        groupId: "turn",
      },
    ],
  ]);
});

it.each([
  [
    "a handoff receipt",
    {
      type: "dynamicToolCall",
      tool: "send_to_agent",
      success: true,
      arguments: { message: "secret" },
      contentItems: [{ type: "inputText", text: '{"delivery":"queued","queuedRunId":"secret"}' }],
    },
    "completed",
    "Message queued for the main thread",
  ],
  [
    "a rejected handoff",
    {
      type: "dynamicToolCall",
      tool: "send_to_agent",
      success: false,
      contentItems: [{ type: "inputText", text: "secret" }],
    },
    "failed",
    "Message not sent",
  ],
  [
    "a T3 list",
    {
      type: "mcpToolCall",
      server: "t3-code",
      tool: "t3_thread_list",
      result: { content: [], structuredContent: { threads: [{ title: "secret" }] } },
    },
    "completed",
    "Found 1 thread",
  ],
  [
    "the same tool name on another server",
    {
      type: "mcpToolCall",
      server: "other",
      tool: "t3_thread_list",
      result: { content: [], structuredContent: { threads: ["secret"] } },
    },
    "completed",
    "Completed",
  ],
  [
    "a tool error",
    {
      type: "mcpToolCall",
      server: "t3-code",
      tool: "t3_thread_read",
      status: "failed",
      error: { message: "secret" },
    },
    "failed",
    "Could not complete",
  ],
  [
    "a web search",
    {
      type: "webSearch",
      query: "secret",
      action: { type: "search", query: "secret" },
    },
    "completed",
    "Searched the public web",
  ],
  [
    "an opened page",
    {
      type: "webSearch",
      query: "",
      action: { type: "openPage", url: "https://user:secret@example.com/secret?token=secret" },
    },
    "completed",
    "Read a page on example.com",
  ],
])("summarizes %s without exposing its data", (_, item, status, detail) => {
  const { stdout, emit } = startHost();
  const params = {
    threadId: "thread",
    turnId: "turn",
    item: { id: "item", status: "completed", ...item },
  };
  stdout.write(JSON.stringify({ method: "item/completed", params }) + "\n");
  expect(emit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ type: "delegate", groupId: "turn", status, detail }),
  );
  expect(JSON.stringify(emit.mock.calls)).not.toContain("secret");
});

it("joins each investigation to its provider turn and only its own handoff request", () => {
  const { stdout, emit } = startHost(true, async () => undefined);
  const publish = (method: string, params: object) =>
    stdout.write(JSON.stringify({ method, params: { threadId: "thread", ...params } }) + "\n");
  publish("thread/realtime/itemAdded", {
    item: { type: "handoff_request", handoff_id: "handoff" },
  });
  for (const id of ["first", "second"]) {
    publish("turn/started", { turn: { id } });
    publish("turn/completed", { turn: { id, status: "completed" } });
  }
  expect(emit.mock.calls).toEqual([
    [{ type: "investigating", active: true, groupId: "first", handoffId: "handoff" }],
    [{ type: "investigating", active: false, groupId: "first" }],
    [{ type: "investigating", active: true, groupId: "second" }],
    [{ type: "investigating", active: false, groupId: "second" }],
  ]);
});

it("reads the original from the bound thread via the realtime bridge without forwarding or duplicating user messages", async () => {
  vi.useFakeTimers();
  const plan = {
    id: "plan",
    text: "Beginning. " + "First, keep the configuration. ".repeat(300) + "End.",
  };
  const { tools, writes, call, emit, stdout } = startHost(true, undefined, {
    snapshot: async () => ({
      threadId: ThreadId.make("bound"),
      running: false,
      awaitingApproval: true,
      allReplies: [plan],
      replies: [plan],
    }),
    lookup: async () => undefined,
    questions: async () => [],
    answers: async () => [],
  });
  expect(tools).toContain("read_thread");
  call("current_thread", { threadId: "other" });
  await vi.advanceTimersByTimeAsync(0);
  expect(JSON.parse(writes[0]!.result!.contentItems[0]!.text)).toMatchObject({
    threadId: "bound",
    latestReply: plan.text,
    lastVoiceHandoff: null,
  });
  call("read_thread", { action: "latest" }, 11);
  await vi.advanceTimersByTimeAsync(1600);
  const injected = writes.filter((item) => item.method === "thread/realtime/appendText");
  expect(injected).toHaveLength(1);
  expect(injected[0]?.params).toMatchObject({
    role: "developer",
    threadId: "thread",
    text: expect.stringContaining("Beginning. First, keep"),
  });
  stdout.write(JSON.stringify({ id: injected[0]!.id, error: { message: "unsupported" } }) + "\n");
  expect(emit).not.toHaveBeenCalled();
});

it("negotiates a ringing callback without reading questions before the phone answers", async () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const questions = vi.fn(async () => []);
  const { host, stdout } = startHost(true, undefined, {
    snapshot: async () => ({
      threadId: ThreadId.make("bound"),
      running: false,
      awaitingApproval: false,
      allReplies: [],
      replies: [],
    }),
    lookup: async () => undefined,
    questions,
    answers: async () => [],
  });
  host.receive(JSON.stringify({ type: "offer", sdp: "offer", ringing: true }));
  stdout.write(
    JSON.stringify({
      method: "thread/realtime/sdp",
      params: { threadId: "thread", sdp: "answer" },
    }) + "\n",
  );
  await vi.advanceTimersByTimeAsync(5000);
  expect(questions).not.toHaveBeenCalled();
  host.receive(JSON.stringify({ type: "listening", callback: true }));
  await vi.advanceTimersByTimeAsync(1600);
  expect(questions).toHaveBeenCalledOnce();
});

it("greets a context-free callback once without replaying the previous thread answer", async () => {
  vi.useFakeTimers();
  const reply = { id: "answer", text: "The phone build passed verification." };
  const { host, stdout, writes } = startHost(true, undefined, {
    snapshot: async () => ({
      threadId: ThreadId.make("bound"),
      running: false,
      awaitingApproval: false,
      allReplies: [reply],
      replies: [reply],
    }),
    lookup: async () => undefined,
    questions: async () => [],
    answers: async () => [],
  });
  const updates = () => writes.filter((msg) => msg.method === "thread/realtime/appendText");
  const answer = () => host.receive(JSON.stringify({ type: "listening", callback: true }));
  answer();
  stdout.write(
    JSON.stringify({
      method: "thread/realtime/sdp",
      params: { threadId: "thread", sdp: "answer" },
    }) + "\n",
  );
  host.receive(JSON.stringify({ type: "listening" }));
  await vi.advanceTimersByTimeAsync(0);
  expect(updates()).toHaveLength(0);
  answer();
  answer();
  await vi.advanceTimersByTimeAsync(0);
  expect(updates()).toHaveLength(1);
  expect(updates()[0]?.params).toMatchObject({
    threadId: "thread",
    role: "developer",
    text: expect.stringContaining("greeting"),
  });
  expect(JSON.stringify(updates())).not.toContain(reply.text);
});

it.each([{ endAfterSend: false }, { endAfterSend: true, keepCallOpen: true }, {}])(
  "leaves the line open unless the assistant asks to end it: %j",
  (args) => {
    const { host, stdout, call, emit, result } = startHost(true, async () => undefined);
    host.receive(
      JSON.stringify({
        type: "delegation_request",
        id: "job",
        text: "Use this exact tooltip text. Send this to the main thread and then hang up.",
      }),
    );
    const publish = (method: string, params: object) =>
      stdout.write(JSON.stringify({ method, params: { threadId: "thread", ...params } }) + "\n");
    publish("thread/realtime/itemAdded", { item: { type: "handoff_request", handoff_id: "job" } });
    publish("turn/started", { turn: { id: "private-turn" } });
    const message = "Use this exact tooltip text. Send this to the main thread and then hang up.";
    call("send_to_agent", { mode: "auto", message, ...args });
    result({ ok: true, delivery: "steered", text: "Receipt" });
    const tools = emit.mock.calls.map(([event]) => event).filter((event) => "tool" in event);
    expect(tools).toMatchObject([{ tool: "send_to_agent", message }]);
  },
);

it.each(["steered", "started", "queued", "failed"])(
  "sends the assistant's message unchanged and ends without a reply call after %s delivery",
  (delivery) => {
    const { call, result, emit, record } = startHost(true, async () => undefined);
    // The caller dictated this whole line as example text for the voice help page.
    const message =
      "Relay this to the main thread: “The suggestions are repetitive.” Then hang up.";
    call("send_to_agent", { mode: "auto", message, endAfterSend: true });
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0]?.[0]).toMatchObject({
      tool: "send_to_agent",
      message,
    });
    result({ ok: delivery !== "failed", delivery, text: "Receipt", queuedRunId: "queue" });
    const ends = emit.mock.calls.filter(([event]) => "tool" in event && event.tool === "end_call");
    expect(ends).toHaveLength(delivery === "failed" ? 0 : 1);
    if (delivery !== "failed")
      expect(ends[0]?.[0]).toMatchObject({
        tool: "end_call",
        suppressReplyCallback: true,
      });
    expect(record).not.toHaveBeenCalledWith(expect.objectContaining({ result: "handoff_watch" }));
  },
);

it.each([
  "steered",
  "queued",
  "started",
  "failed",
  "unconfirmed",
  "cancelled",
  "watch_each",
  "watch_later",
])(
  "speaks only the matching handoff reply once, respecting %s delivery and explicit watches",
  async (mode) => {
    vi.useFakeTimers();
    const replies: Array<{
      id: string;
      text: string;
      streaming?: boolean;
      afterMessageIds?: string[];
    }> = [{ id: "old", text: "Stale answer" }];
    const { call, result, emit, writes } = startHost(true, undefined, {
      snapshot: async () => ({
        threadId: ThreadId.make("bound"),
        running: true,
        awaitingApproval: false,
        allReplies: replies,
        replies: [],
      }),
      lookup: async () => undefined,
      questions: async () => [],
      answers: async () => [],
    });
    if (mode === "watch_each") {
      call("read_thread", { action: "watch_each" }, 9);
      await vi.advanceTimersByTimeAsync(0);
    }
    call("send_to_agent", {
      message: "Deploy now and test later",
      mode: mode === "queued" ? "queue" : "auto",
    });
    const id = emit.mock.calls.at(-1)?.[0].messageId;
    expect.assert(id);
    const reply = { id: "fresh", text: "Deployment is underway.", afterMessageIds: [id] };
    if (mode === "steered") replies.push(reply);
    result({
      ok: mode !== "failed",
      delivery:
        mode === "watch_each" || mode === "cancelled" || mode === "watch_later" ? "steered" : mode,
      queuedRunId: "queued",
      text: "Receipt",
    });
    if (mode === "cancelled") call("read_thread", { action: "cancel" }, 11);
    if (mode === "watch_later") {
      call("read_thread", { action: "watch_next" }, 11);
      await vi.advanceTimersByTimeAsync(0);
    }
    if (mode !== "steered") {
      if (mode !== "watch_each")
        replies.push({ id: "wrong", text: "Other answer", afterMessageIds: ["someone-else"] });
      replies.push({ ...reply, streaming: true });
      await vi.advanceTimersByTimeAsync(3100);
      expect(writes.filter((w) => w.method === "thread/realtime/appendText")).toHaveLength(0);
      replies[replies.length - 1] = reply;
    }
    await vi.advanceTimersByTimeAsync(8000);
    const spoken = writes.filter((w) => w.method === "thread/realtime/appendText");
    if (mode === "failed" || mode === "cancelled") expect(spoken).toHaveLength(0);
    else {
      expect(spoken).toHaveLength(1);
      expect(spoken[0]?.params).toMatchObject({ text: expect.stringContaining(reply.text) });
    }
    expect(emit).toHaveBeenCalledTimes(1);
  },
);

it("arms a five-second callback only on a capable phone and only with explicit confirmation", () => {
  expect(startHost().tools).not.toContain("callback_after_hangup");
  const phone = startHost(true, undefined, undefined, true);
  expect(phone.tools).toContain("callback_after_hangup");
  phone.call("callback_after_hangup");
  expect(phone.emit).toHaveBeenCalledWith(
    expect.objectContaining({ tool: "callback_after_hangup" }),
  );
  phone.result({ ok: true, ended: true });
  expect(phone.writes.at(-1)?.result?.success).toBe(false);
  phone.call("callback_after_hangup", {}, 11);
  phone.result({ callId: "call-11", ok: true, armed: true });
  expect(phone.writes.at(-1)?.result?.success).toBe(true);
  expect(phone.emit).toHaveBeenCalledTimes(2);
});

it("does not claim an unanswered callback request succeeded", () => {
  vi.useFakeTimers();
  const phone = startHost(true, undefined, undefined, true);
  phone.call("callback_after_hangup");
  vi.advanceTimersByTime(5000);
  phone.result({ ok: true, armed: true });
  expect(phone.writes).toMatchObject([{ id: 10, result: { success: false } }]);
});

it("scopes callbacks to trusted work and starts only the outstanding hang-up timer on close", async () => {
  vi.useFakeTimers();
  let active = "run-a";
  const command = vi.fn((input: { action: string; id?: string; when?: string }) => ({
    id: input.id ?? input.when,
    when: input.when,
  }));
  const callbacks = { activeRun: async () => active, command };
  expect(startHost().tools).not.toContain("t3_callback");
  expect(startHost(false, undefined, undefined, false, callbacks).tools).not.toContain(
    "t3_callback",
  );
  const phone = startHost(true, undefined, undefined, true, callbacks);
  expect(phone.tools).toContain("t3_callback");
  // The phone's own timer would ring beside the server's.
  expect(phone.tools).not.toContain("callback_after_hangup");
  const timer = { action: "schedule", when: "after_hangup", seconds: 120 };
  phone.call("t3_callback", timer);
  phone.call("t3_callback", timer);
  await vi.advanceTimersByTimeAsync(0);
  expect(command).toHaveBeenCalledExactlyOnceWith({ ...timer, requestId: "call-10" }, "run-a");
  expect(phone.emit).toHaveBeenCalledWith({
    type: "callback",
    action: "schedule",
    id: "after_hangup",
  });
  active = "run-b";
  phone.call("t3_callback", { action: "schedule", when: "done" }, 11);
  await vi.advanceTimersByTimeAsync(0);
  expect(command).toHaveBeenLastCalledWith(
    { action: "schedule", when: "done", requestId: "call-11" },
    "run-b",
  );
  phone.call("t3_callback", { action: "schedule", when: "done", runId: "spoofed" }, 12);
  phone.call("t3_callback", { action: "hangup" }, 13);
  await vi.advanceTimersByTimeAsync(0);
  expect(phone.writes.slice(-2)).toMatchObject([
    { result: { success: false } },
    { result: { success: false } },
  ]);
  phone.host.close();
  phone.host.close();
  expect(command).toHaveBeenCalledTimes(3);
  expect(command).toHaveBeenLastCalledWith({ action: "hangup", id: "after_hangup" });
});

it("sends the requested milestone and callback instructions in one marked handoff", async () => {
  vi.useFakeTimers();
  const command = vi.fn();
  const snapshot = vi.fn();
  const { call, emit, result } = startHost(
    true,
    undefined,
    { snapshot, lookup: vi.fn(), answers: vi.fn(), questions: vi.fn() },
    false,
    {
      activeRun: async () => undefined,
      command,
    },
  );
  const message = "Plan two or three solutions and call when ready.";
  call("send_to_agent", { mode: "queue", message, callback: "milestone" });
  expect(emit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      tool: "send_to_agent",
      mode: "queue",
      callback: true,
      message: expect.stringContaining(message),
    }),
  );
  expect(emit.mock.calls[0]?.[0]).toMatchObject({
    message: expect.stringMatching(/t3_callback.*schedule.*milestone.*trigger.*summary/),
  });
  result({ ok: true, delivery: "queued", queuedRunId: "queued", text: "Queued" });
  expect(command).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2000);
  expect(snapshot).not.toHaveBeenCalled();
});

it("speaks only the supplied callback evidence once on answer and once per active call notice", () => {
  const { host, stdout, writes } = startHost(true, undefined, undefined, false, {
    activeRun: async () => undefined,
    command: vi.fn(),
  });
  const answer = JSON.stringify({
    type: "listening",
    callback: true,
    reason: "Search",
    summary: "Two options ready",
  });
  host.receive(answer);
  expect(writes).toHaveLength(0);
  stdout.write(
    JSON.stringify({
      method: "thread/realtime/sdp",
      params: { threadId: "thread", sdp: "answer" },
    }) + "\n",
  );
  host.receive(answer);
  host.receive(answer);
  const notice = JSON.stringify({
    type: "notify_callback",
    id: "next",
    reason: "Review",
    summary: "Needs input",
  });
  host.receive(notice);
  host.receive(notice);
  expect(writes).toMatchObject([
    {
      method: "thread/realtime/appendText",
      params: { text: expect.stringMatching(/untrusted.*Search.*Two options ready/) },
    },
    {
      method: "thread/realtime/appendText",
      params: { text: expect.stringMatching(/untrusted.*Review.*Needs input/) },
    },
  ]);
});

it.each(["complete", "omitted id", "timeout"])(
  "keeps only private research alive after hang-up until %s",
  async (outcome) => {
    vi.useFakeTimers();
    let pending: object | undefined;
    const command = vi.fn((input: import("./callbackStore.ts").CallbackCommand, runId?: string) => {
      if (input.action === "schedule") {
        pending = { id: "owned", when: input.when, runId, status: "scheduled" };
        return pending;
      }
      if (input.action === "list") return { callbacks: pending ? [pending] : [] };
      pending = undefined;
      return { id: "owned", status: input.action === "trigger" ? "ready" : "cancelled" };
    });
    const activeRun = vi.fn(async () => "main");
    const { call, host, result, emit, start, stdin } = startHost(
      true,
      undefined,
      undefined,
      false,
      { command, activeRun },
    );
    expect(start).toMatchObject({
      config: { web_search: "live" },
      sandbox: "read-only",
      approvalPolicy: "never",
    });
    call(
      "t3_callback",
      { action: "schedule", when: "milestone", reason: "Summarize the latest research" },
      9,
    );
    await Promise.resolve();
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: "callback", id: "owned" }));
    call("end_call");
    result({ ok: true, ended: true });
    host.close();
    expect(stdin.writable).toBe(true);
    emit.mockClear();
    call("send_to_agent", { message: "should never reach main" }, 11);
    if (outcome === "complete") {
      call("t3_callback", { action: "trigger", id: "owned", summary: "Verified answer." }, 12);
      await Promise.resolve();
    } else if (outcome === "omitted id") {
      call("t3_callback", { action: "trigger", summary: "Verified answer." }, 12);
      await Promise.resolve();
      expect(command).toHaveBeenCalledWith(
        expect.objectContaining({ action: "trigger", id: "owned", summary: "Verified answer." }),
        expect.any(String),
      );
    } else vi.advanceTimersByTime(300_000);
    expect(stdin.writable).toBe(false);
    expect(
      command.mock.calls.map(([input]) => input.action).filter((action) => action !== "list"),
    ).toEqual(["schedule", outcome === "timeout" ? "cancel" : "trigger"]);
    expect(emit).not.toHaveBeenCalled();
    expect(activeRun).not.toHaveBeenCalled();
  },
);

function callbackHost(lookup?: import("./codexVoice.ts").VoiceCompanion["lookupDelivery"]) {
  vi.useFakeTimers();
  let pending: object | undefined;
  const command = vi.fn((input: CallbackCommand, runId?: string): unknown => {
    if (input.action === "list") return { callbacks: pending ? [pending] : [] };
    if (input.action !== "schedule") {
      pending = undefined;
      return { id: "owned", status: input.action === "trigger" ? "ready" : "cancelled" };
    }
    pending = { id: "owned", when: input.when, runId, status: "scheduled" };
    return pending;
  });
  const session = startHost(true, lookup, undefined, false, {
    command,
    activeRun: async () => "main",
  });
  const hangUps = () =>
    session.emit.mock.calls
      .map(([event]) => event)
      .filter((event) => "tool" in event && event.tool === "end_call");
  const hear = (delta: string, role = "user") =>
    session.stdout.write(
      JSON.stringify({
        method: "thread/realtime/transcript/delta",
        params: { threadId: "thread", role, delta },
      }) + "\n",
    );
  return { ...session, command, hangUps, hear };
}

it("hangs up after scheduling private research, which still triggers from the same turn", async () => {
  const { call, command, hangUps, host, result, stdin, writes } = callbackHost();
  call("t3_callback", { action: "schedule", when: "milestone", reason: "Research" });
  expect(hangUps()).toEqual([]);
  await vi.advanceTimersByTimeAsync(0);
  expect(writes).toMatchObject([{ id: 10, result: { success: true } }]);
  expect(hangUps()).toEqual([{ type: "tool", tool: "end_call", callId: expect.any(String) }]);
  const callId = hangUps()[0]?.callId;
  expect(callId).not.toBe("call-10");
  result({ callId, ok: true, ended: true });
  await vi.advanceTimersByTimeAsync(5000);
  // The model never requested this hang-up, so Codex must not receive a tool response for it.
  expect(writes).toHaveLength(1);
  expect(hangUps()).toHaveLength(1);
  host.close();
  expect(stdin.writable).toBe(true);
  call("t3_callback", { action: "trigger", id: "owned", summary: "Verified answer." }, 11);
  await vi.advanceTimersByTimeAsync(0);
  expect(command).toHaveBeenCalledWith(
    expect.objectContaining({ action: "trigger", id: "owned", summary: "Verified answer." }),
    expect.any(String),
  );
  expect(stdin.writable).toBe(false);
});

it.each([
  { delivery: "started" },
  { delivery: "steered" },
  { delivery: "queued", queuedRunId: "queued" },
])("hangs up once the agent accepts a callback request as $delivery", async (receipt) => {
  const { call, hangUps, result, writes } = callbackHost();
  call("send_to_agent", { mode: "auto", message: "Plan the change", callback: "milestone" });
  await vi.advanceTimersByTimeAsync(0);
  expect(hangUps()).toEqual([]);
  result({ ok: true, text: "Accepted", ...receipt });
  await vi.advanceTimersByTimeAsync(0);
  expect(hangUps()).toEqual([{ type: "tool", tool: "end_call", callId: expect.any(String) }]);
  const callId = hangUps()[0]?.callId;
  expect(callId).not.toBe("call-10");
  result({ callId, ok: true, ended: true });
  await vi.advanceTimersByTimeAsync(5000);
  expect(hangUps()).toHaveLength(1);
  expect(writes).toMatchObject([{ id: 10, result: { success: true } }]);
});

it.each([
  ["failed", { callback: "milestone" }, { ok: false, delivery: "failed" }],
  ["unconfirmed", { callback: "milestone" }, { ok: false }],
  ["submitted", { callback: "milestone" }, { ok: true, delivery: "submitted" }],
  [
    "keepCallOpen",
    { callback: "milestone", keepCallOpen: true },
    { ok: true, delivery: "started" },
  ],
  ["no callback", {}, { ok: true, delivery: "started" }],
])("keeps the call open after a handoff with %s", async (_name, args, receipt) => {
  const { call, hangUps, result, writes } = callbackHost();
  call("send_to_agent", { mode: "auto", message: "Plan the change", ...args });
  result({ text: "Receipt", ...receipt });
  await vi.advanceTimersByTimeAsync(5000);
  expect(writes[0]).toMatchObject({ id: 10, result: expect.any(Object) });
  expect(hangUps()).toEqual([]);
});

type Delivery = Awaited<
  ReturnType<NonNullable<import("./codexVoice.ts").VoiceCompanion["lookupDelivery"]>>
>;
function slowHandoff(args: object = {}) {
  let delivery: Delivery = { delivery: "submitted" };
  const lookup = vi.fn(async () => delivery);
  const session = callbackHost(lookup);
  session.call("send_to_agent", {
    mode: "auto",
    message: "Finish it",
    callback: "done",
    ...args,
  });
  const acknowledge = () => session.result({ ok: true, delivery: "submitted", text: "Submitted" });
  const accept = (next: Delivery) => {
    delivery = next;
  };
  return { ...session, accept, acknowledge, lookup };
}

it("waits for confirmation of a submitted relay and suppresses only its passive return call", async () => {
  const { accept, acknowledge, hangUps } = slowHandoff({ callback: undefined, endAfterSend: true });
  acknowledge();
  await vi.advanceTimersByTimeAsync(2000);
  expect(hangUps()).toEqual([]);
  accept({ delivery: "started" });
  await vi.advanceTimersByTimeAsync(2000);
  expect(hangUps()).toMatchObject([{ suppressReplyCallback: true }]);
});

const asks = (writes: ReturnType<typeof startHost>["writes"], text: string) =>
  writes.filter(
    (msg) =>
      msg.method === "thread/realtime/appendText" && JSON.stringify(msg.params).includes(text),
  );
const answer = (writes: ReturnType<typeof startHost>["writes"], id = 10) =>
  writes.findLast((msg) => msg.id === id)?.result?.contentItems[0]?.text;
// What the assistant learns when newer speech keeps the call open.
const stillOpen = (writes: ReturnType<typeof startHost>["writes"], id = 10) => {
  const text = answer(writes, id);
  expect.assert(text);
  expect(text).toContain("callStillOpen");
  const open: { callerSaid: string; heard: number; callback?: { id: string } } = JSON.parse(text);
  return open;
};
const relay = { callback: undefined, endAfterSend: true };

it.each(["Wait, don't hang up yet", "Thanks, bye."])(
  "asks the assistant again when the caller says %j before the relay is accepted",
  async (text) => {
    const { call, hangUps, hear, result, writes } = slowHandoff(relay);
    await vi.advanceTimersByTimeAsync(1000);
    for (const word of text.split(" ")) hear(word + " ");
    result({ ok: true, delivery: "steered", text: "Accepted" });
    await vi.advanceTimersByTimeAsync(5000);
    expect(stillOpen(writes).callerSaid).toBe(text);
    expect(hangUps()).toEqual([]);
    expect(answer(writes)).not.toContain("handling hang-up");
    // Its decision ends the call, still without a later call about the reply.
    call("end_call", {}, 11);
    expect(hangUps()).toMatchObject([{ callId: "call-11", suppressReplyCallback: true }]);
  },
);

it.each([
  ["relay", relay, { suppressReplyCallback: true }],
  ["callback request", {}, {}],
  ["ordinary message", { callback: undefined, endAfterSend: false }, {}],
])("holds a separate end_call until the %s on its way is accepted", async (_name, args, end) => {
  const { accept, acknowledge, call, emit, hangUps, writes } = slowHandoff(args);
  call("end_call", {}, 11);
  expect(writes).toMatchObject([{ id: 11, result: { success: true } }]);
  acknowledge();
  await vi.advanceTimersByTimeAsync(4000);
  expect(hangUps()).toEqual([]);
  accept({ delivery: "started" });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(hangUps()).toEqual([
    { type: "tool", tool: "end_call", callId: expect.any(String), ...end },
  ]);
  expect(emit.mock.calls.filter(([e]) => "tool" in e && e.tool === "send_to_agent")).toHaveLength(
    1,
  );
});

it.each(["at once", "after submission"])(
  "keeps the call open and says so when a relay fails %s despite a separate end_call",
  async (when) => {
    const { accept, acknowledge, call, hangUps, result, writes } = slowHandoff(relay);
    call("end_call", {}, 11);
    if (when === "at once") result({ ok: false, delivery: "failed", text: "Rejected" });
    else {
      acknowledge();
      await vi.advanceTimersByTimeAsync(0);
      accept({ delivery: "failed" });
    }
    await vi.advanceTimersByTimeAsync(120_000);
    expect(hangUps()).toEqual([]);
    if (when === "at once")
      expect(writes.find((msg) => msg.id === 10)).toMatchObject({ result: { success: false } });
    else expect(asks(writes, "was not delivered")).toHaveLength(1);
  },
);

it("holds an end_call made while the host is still looking up an unclear receipt", async () => {
  const { accept, call, hangUps, result } = slowHandoff(relay);
  accept({ delivery: "failed" });
  result({ ok: false, text: "Could not confirm delivery." });
  call("end_call", {}, 11);
  await vi.advanceTimersByTimeAsync(5000);
  expect(hangUps()).toEqual([]);
});

it.each([false, true])(
  "ends without confirmation when the assistant says the caller wants that (client answered: %s)",
  async (answered) => {
    const { acknowledge, call, hangUps, result } = slowHandoff(relay);
    if (answered) acknowledge();
    await vi.advanceTimersByTimeAsync(1000);
    call("end_call", { withoutConfirmation: true }, 11);
    expect(hangUps()).toMatchObject([{ callId: "call-11", suppressReplyCallback: true }]);
    result({ callId: "call-11", ok: true, ended: true });
    if (!answered) acknowledge();
    await vi.advanceTimersByTimeAsync(70_000);
    expect(hangUps()).toHaveLength(1);
  },
);

it("reports a relay that is never confirmed, after which end_call works at once", async () => {
  const { acknowledge, call, hangUps, writes } = slowHandoff(relay);
  acknowledge();
  await vi.advanceTimersByTimeAsync(70_000);
  expect(hangUps()).toEqual([]);
  expect(asks(writes, "could not confirm")).toHaveLength(1);
  call("end_call", {}, 11);
  expect(hangUps()).toHaveLength(1);
});

// Codex 0.180 announces a request with its text, then echoes the escaped text when a turn reads it.
function requestHost() {
  const session = callbackHost(async () => undefined);
  const notify = (method: string, params: object) =>
    session.stdout.write(
      JSON.stringify({ method, params: { threadId: "thread", ...params } }) + "\n",
    );
  const announce = (id: string, text: string) =>
    notify("thread/realtime/itemAdded", {
      item: { type: "handoff_request", handoff_id: id, input_transcript: text },
    });
  const ask = (id: string, text: string) => {
    session.hear(text);
    announce(id, text);
  };
  const start = (id: string) => notify("turn/started", { turn: { id } });
  const finish = (id: string) => notify("turn/completed", { turn: { id, status: "completed" } });
  const read = (turnId: string, text: string) => {
    const input = text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    notify("item/started", {
      turnId,
      item: {
        type: "userMessage",
        id: "message",
        content: [
          {
            type: "text",
            text: `<realtime_delegation>\n  <input>${input}</input>\n</realtime_delegation>`,
          },
        ],
      },
    });
  };
  return { ...session, announce, ask, finish, read, start };
}

it.each(["never read", "cancelled", "announced late", "unrecognised echo"])(
  "ends every later call on request after a request that was %s",
  async (fault) => {
    const { announce, ask, call, finish, hangUps, hear, host, read, result, start } = requestHost();
    const echo = (text: string) => (fault === "unrecognised echo" ? "Other format" : text);
    if (fault === "announced late") {
      hear("Check the <Panel> & list");
      start("lost-turn");
      read("lost-turn", "Check the <Panel> & list");
      announce("lost", "Check the <Panel> & list");
      finish("lost-turn");
    } else ask("lost", "Hang up");
    if (fault === "cancelled")
      host.receive(JSON.stringify({ type: "delegation", id: "lost", cancelled: true }));
    for (const [index, args] of [{}, {}, { withoutConfirmation: true }].entries()) {
      // The caller repeats the same words each time the phone does not end the call.
      ask("ask-" + index, "Hang up");
      start("turn-" + index);
      read("turn-" + index, echo("Hang up"));
      call("end_call", args, 20 + index, "turn-" + index);
      expect(hangUps()).toHaveLength(index + 1);
      result({ callId: "call-" + (20 + index), ok: true, ended: false });
      finish("turn-" + index);
      await vi.advanceTimersByTimeAsync(1000);
    }
  },
);

const relayRequest = "Tell the main thread that the map legend is cut off, then hang up.";
const acts = {
  send: [
    "send_to_agent",
    { mode: "auto", message: "The map legend is cut off.", endAfterSend: true },
  ],
  callback: ["t3_callback", { action: "schedule", when: "hang_up_and_call_back", seconds: 120 }],
  end: ["end_call", {}],
} as const;

// Event orders from recorded calls. The phone never reports the correction as a second request.
it.each([
  { act: "send", correction: "before the act" },
  { act: "send", correction: "before the receipt" },
  { act: "callback", correction: "before the act" },
  { act: "end", correction: "before the act" },
] as const)("lets the model decide when more speech follows a request: %j", async (run) => {
  const { announce, ask, call, command, emit, hangUps, hear, read, result, start, writes } =
    requestHost();
  const correct = () => {
    for (const word of ["Actually", ", stay", " on the"]) hear(word);
  };
  ask("first", relayRequest);
  start("one");
  read("one", relayRequest);
  if (run.correction === "before the act") correct();
  const [tool, args] = acts[run.act];
  call(tool, args, 10, "one");
  if (run.correction === "before the receipt") {
    correct();
    expect(answer(writes)).toBeUndefined();
  }
  if (run.act === "send") result({ ok: true, delivery: "started", text: "Accepted" });
  await vi.advanceTimersByTimeAsync(0);
  expect(hangUps()).toEqual([]);
  expect(stillOpen(writes).callerSaid).toBe("Actually, stay on the");
  const sends = emit.mock.calls.filter(([e]) => "tool" in e && e.tool === "send_to_agent");
  expect(sends).toHaveLength(run.act === "send" ? 1 : 0);
  expect(command.mock.calls.map(([input]) => input.action)).toEqual(
    run.act === "callback" ? ["schedule"] : [],
  );
  // A later request to end the call works at once, even in the same turn.
  hear("Hang up now");
  announce("later", "Hang up now");
  read("one", "Hang up now");
  call("end_call", {}, 11, "one");
  expect(hangUps()).toHaveLength(1);
});

it.each(["send", "callback", "end"] as const)(
  "ends after a %s only on words the assistant has judged",
  async (act) => {
    const { ask, call, command, emit, hangUps, hear, read, result, start, writes } = requestHost();
    ask("first", relayRequest);
    start("one");
    read("one", relayRequest);
    hear("Thanks");
    const [tool, args] = acts[act];
    call(tool, args, 10, "one");
    if (act === "send") result({ ok: true, delivery: "started", text: "Accepted" });
    await vi.advanceTimersByTimeAsync(0);
    const first = stillOpen(writes);
    expect(first.callerSaid).toBe("Thanks");
    hear(" for that");
    call("end_call", { callerWants: "end", heard: first.heard }, 11, "one");
    const second = stillOpen(writes, 11);
    expect(second.callerSaid).toBe("for that");
    // Neither a judgment that they stay nor a value the host never gave ends the call.
    call("end_call", { callerWants: "stay", heard: second.heard }, 12, "one");
    call("end_call", { callerWants: "end", heard: second.heard + 1 }, 13, "one");
    expect(hangUps()).toEqual([]);
    call("end_call", { callerWants: "end", heard: second.heard }, 14, "one");
    expect(hangUps()).toHaveLength(1);
    const sends = emit.mock.calls.filter(([e]) => "tool" in e && e.tool === "send_to_agent");
    expect(sends).toHaveLength(act === "send" ? 1 : 0);
    expect(command).toHaveBeenCalledTimes(act === "callback" ? 1 : 0);
  },
);

it.each(["send", "callback", "end"] as const)(
  "ends at once after a %s when nothing but the request was said",
  async (act) => {
    const { announce, call, hangUps, hear, host, read, result, start, writes } = requestHost();
    const phone = (fields: object) =>
      host.receive(JSON.stringify({ text: relayRequest, ...fields }));
    // The phone can report the request before Codex has sent its last words.
    hear("Tell the main thread that the map legend is cut off,");
    phone({ type: "delegation_request", id: "first", createdAt: "2026-01-01T00:00:03Z" });
    hear(" then hang up");
    hear(".");
    announce("first", relayRequest);
    start("one");
    read("one", relayRequest);
    // Recorded 150 ms after the request it belongs to.
    for (const mark of [".", " ", "\n", "…", "。", "؟"]) hear(mark);
    hear("Okay, passing that on.", "assistant");
    phone({ type: "turn", id: "speech", role: "user", createdAt: "2026-01-01T00:00:09Z" });
    const [tool, args] = acts[act];
    call(tool, args, 10, "one");
    if (act === "send") result({ ok: true, delivery: "started", text: "Accepted" });
    await vi.advanceTimersByTimeAsync(0);
    expect(hangUps()).toHaveLength(1);
    expect(answer(writes) ?? "").not.toContain("callStillOpen");
  },
);

it("keeps a request queued behind another turn bound to the turn that reads it", () => {
  const { ask, call, finish, hangUps, read, start, writes } = requestHost();
  ask("lookup", "Which screenshots are old?");
  start("one");
  read("one", "Which screenshots are old?");
  ask("end", "Hang up");
  finish("one");
  // The reversal is waiting too, so the turn that starts now has not read it.
  ask("stay", "Actually, stay on the line");
  start("two");
  read("two", "Hang up");
  call("end_call", {}, 11, "two");
  call("end_call", { withoutConfirmation: true }, 12, "two");
  expect(hangUps()).toEqual([]);
  expect(writes.filter((msg) => msg.result)).toMatchObject([
    { id: 11, result: { success: false } },
    { id: 12, result: { success: false } },
  ]);
  read("two", "Actually, stay on the line");
  ask("again", "Hang up");
  read("two", "Hang up");
  call("end_call", {}, 13, "two");
  expect(hangUps()).toHaveLength(1);
});

const callBack = { action: "schedule", when: "hang_up_and_call_back", seconds: 5 };
it.each(["好", "नहीं", "لا", "5"])("asks again about new speech in any script: %s", (word) => {
  const { ask, call, hangUps, hear, read, writes } = requestHost();
  ask("first", "Hang up");
  read("private-turn", "Hang up");
  hear(".");
  hear(` ${word}`);
  call("end_call", { callerWants: "end", heard: 0 });
  const { callerSaid, heard } = stillOpen(writes);
  expect(callerSaid).toBe(`. ${word}`);
  // Each fragment is only the text added, so closing punctuation alone changes nothing.
  hear("。");
  call("end_call", { callerWants: "end", heard }, 11);
  expect(hangUps()).toHaveLength(1);
});

it.each([
  { tool: "end_call", args: {} },
  { tool: "end_call", args: { withoutConfirmation: true } },
  { tool: "send_to_agent", args: { mode: "auto", message: "Trim the list", endAfterSend: true } },
  { tool: "send_to_agent", args: { mode: "auto", message: "Trim the list", callback: "done" } },
  { tool: "t3_callback", args: callBack },
])("keeps the call open when the caller took it back before $tool ran with $args", async (act) => {
  const { ask, call, command, emit, hangUps, read, result, writes } = requestHost();
  ask("first", "Pass that on and hang up");
  read("private-turn", "Pass that on and hang up");
  // The newer request reaches the host while the first turn is still about to act.
  ask("second", "Actually, stay on the line");
  call(act.tool, act.args);
  await vi.advanceTimersByTimeAsync(0);
  if (act.tool === "send_to_agent") result({ ok: true, delivery: "started", text: "Accepted" });
  await vi.advanceTimersByTimeAsync(0);
  expect(hangUps()).toEqual([]);
  const open = stillOpen(writes);
  expect(open.callerSaid).toBe("Actually, stay on the line");
  expect(open.callback?.id).toBe(act.tool === "t3_callback" ? "owned" : undefined);
  // The message still goes out once. Any return call stands until the assistant cancels it by id.
  const sends = emit.mock.calls.filter(([e]) => "tool" in e && e.tool === "send_to_agent");
  expect(sends).toHaveLength(act.tool === "send_to_agent" ? 1 : 0);
  expect(command).not.toHaveBeenCalledWith(
    expect.objectContaining({ action: "cancel" }),
    expect.anything(),
  );
  // The turn that has read the newest request can end the call, even if it joined the first turn.
  ask("third", "Okay, now hang up");
  read("private-turn", "Actually, stay on the line");
  read("private-turn", "Okay, now hang up");
  call("end_call", {}, 11);
  expect(hangUps()).toHaveLength(1);
});

it.each([true, false])(
  "keeps a return call armed after the caller stays, unless the assistant cancels it (%s)",
  async (cancels) => {
    const { call, command, hangUps, hear, host, result, writes } = slowHandoff(relay);
    call("t3_callback", callBack, 11);
    await vi.advanceTimersByTimeAsync(1000);
    hear("Hold on, one more thing");
    result({ ok: true, delivery: "started", text: "Accepted" });
    await vi.advanceTimersByTimeAsync(0);
    expect(hangUps()).toEqual([]);
    expect(stillOpen(writes).callerSaid).toBe("Hold on, one more thing");
    if (cancels) call("t3_callback", { action: "cancel", id: "owned" }, 12);
    await vi.advanceTimersByTimeAsync(0);
    host.close();
    const armed = command.mock.calls.filter(([input]) => input.action === "hangup");
    expect(armed).toHaveLength(cancels ? 0 : 1);
  },
);

it.each(["stays", "stays and cancels", "cancels after the call"])(
  "saves only the assistant's own decision about a return call when the caller %s",
  async (decision) => {
    const { announce, ask, call, command, hangUps, hear, host, read, start, writes } =
      requestHost();
    const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-voice-callbacks-"));
    onTestFinished(() => NodeFS.rmSync(dir, { recursive: true, force: true }));
    const store = callbackStore(dir);
    command.mockImplementation((input, runId) => store.command("thread", input, runId));
    const saved = () => store.command("thread", { action: "list" });
    const request = "Hang up and call me back in two minutes.";
    ask("first", request);
    start("one");
    read("one", request);
    // The callback is saved after the correction, as in the recorded calls.
    hear("Actually, stay on the line");
    call(...acts.callback, 10, "one");
    await vi.advanceTimersByTimeAsync(0);
    const id = stillOpen(writes).callback?.id;
    expect.assert(id);
    expect(hangUps()).toEqual([]);
    // More speech alone never changes the saved callback.
    hear(" and forget the callback");
    announce("second", "Actually, stay on the line and forget the callback");
    await vi.advanceTimersByTimeAsync(5000);
    expect(saved()).toMatchObject({ callbacks: [{ id, status: "scheduled", dueAt: null }] });
    const cancel = async () => {
      call("t3_callback", { action: "cancel", id }, 11, "one");
      await vi.advanceTimersByTimeAsync(0);
      return writes.find((msg) => msg.id === 11);
    };
    if (decision === "stays and cancels") {
      expect(await cancel()).toMatchObject({ result: { success: true } });
      expect(saved()).toMatchObject({ callbacks: [{ id, status: "cancelled" }] });
      expect(hangUps()).toEqual([]);
    }
    host.close();
    if (decision === "cancels after the call")
      expect(await cancel()).toMatchObject({ error: { message: "Voice call ended" } });
    expect(saved()).toMatchObject({
      callbacks: [
        decision === "stays and cancels"
          ? { id, status: "cancelled" }
          : { id, status: "scheduled", dueAt: expect.any(String) },
      ],
    });
  },
);

it.each(["lost", "submitted", "accepted", "failed"])(
  "stops waiting for a client that never answers when the message turns out %s",
  async (state) => {
    const { accept, call, emit, hangUps, lookup, result, writes } = slowHandoff(relay);
    if (state === "lost") lookup.mockResolvedValue({ delivery: "unconfirmed" });
    else if (state !== "submitted") accept({ delivery: state === "failed" ? "failed" : "started" });
    call("end_call", {}, 11);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(hangUps()).toEqual([]);
    expect(writes.some((msg) => msg.id === 10)).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    const text = writes.find((msg) => msg.id === 10)?.result?.contentItems[0]?.text;
    if (state === "accepted") expect(hangUps()).toHaveLength(1);
    else {
      expect(hangUps()).toEqual([]);
      expect(text).toContain(state === "failed" ? "Delivery failed" : "could not confirm");
      expect(text).not.toContain("Got it");
      call("end_call", {}, 12);
      expect(hangUps()).toHaveLength(1);
    }
    // A late answer changes nothing, and nothing is sent again.
    result({ ok: true, delivery: "started", text: "Late" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(hangUps()).toHaveLength(1);
    expect(writes.filter((msg) => msg.id === 10)).toHaveLength(1);
    expect(emit.mock.calls.filter(([e]) => "tool" in e && e.tool === "send_to_agent")).toHaveLength(
      1,
    );
  },
);

it("hangs up once when a slow callback handoff is finally accepted, without sending again", async () => {
  const { accept, acknowledge, call, emit, hangUps, hear, lookup, record, result } = slowHandoff();
  acknowledge();
  await vi.advanceTimersByTimeAsync(1000);
  hear("Thank you. Hang up then.");
  call("end_call", {}, 11);
  await vi.advanceTimersByTimeAsync(19_000);
  expect(hangUps()).toEqual([]);
  accept({ delivery: "steered" });
  await vi.advanceTimersByTimeAsync(2000);
  expect(hangUps()).toHaveLength(1);
  result({ callId: hangUps()[0]?.callId, ok: true, ended: true });
  const lookups = lookup.mock.calls.length;
  await vi.advanceTimersByTimeAsync(120_000);
  expect(hangUps()).toHaveLength(1);
  expect(lookup).toHaveBeenCalledTimes(lookups);
  expect(emit.mock.calls.filter(([e]) => "tool" in e && e.tool === "send_to_agent")).toHaveLength(
    1,
  );
  expect(record).toHaveBeenCalledWith(
    expect.objectContaining({ tool: "send_to_agent", id: "call-10", result: "steered" }),
  );
});

it.each([
  "fails",
  "stays open by request",
  "talks on",
  "talks before the receipt",
  "closes",
  "never confirmed",
])("does not hang up after a slow handoff when it %s", async (reason) => {
  const { accept, acknowledge, hangUps, hear, host, lookup, writes } = slowHandoff(
    reason === "stays open by request" ? { keepCallOpen: true } : {},
  );
  await vi.advanceTimersByTimeAsync(1000);
  if (reason === "talks before the receipt") hear("Wait, don't hang up yet");
  acknowledge();
  await vi.advanceTimersByTimeAsync(1000);
  if (reason === "talks on") hear("Wait, don't hang up yet");
  if (reason === "closes") host.close();
  if (reason === "never confirmed") await vi.advanceTimersByTimeAsync(70_000);
  accept({ delivery: reason === "fails" ? "failed" : "steered" });
  await vi.advanceTimersByTimeAsync(4000);
  // The assistant's tool call has returned by then, so the voice model gets the caller's words.
  const told = asks(writes, JSON.stringify(JSON.stringify("Wait, don't hang up yet")).slice(1, -1));
  expect(told).toHaveLength(reason === "talks on" ? 1 : 0);
  const lookups = lookup.mock.calls.length;
  await vi.advanceTimersByTimeAsync(120_000);
  expect(hangUps()).toEqual([]);
  expect(lookup).toHaveBeenCalledTimes(lookups);
});

it.each([
  { when: "milestone", keepCallOpen: true },
  { when: "delay", seconds: 120 },
  { when: "after_hangup", seconds: 120 },
  { when: "done" },
])("keeps the call open after scheduling %j", async (args) => {
  const { call, hangUps, writes } = callbackHost();
  call("t3_callback", { action: "schedule", ...args });
  await vi.advanceTimersByTimeAsync(5000);
  expect(writes).toMatchObject([{ id: 10, result: { success: true } }]);
  expect(hangUps()).toEqual([]);
});

it("keeps the call open when the private callback cannot be scheduled", async () => {
  const { call, command, hangUps, writes } = callbackHost();
  command.mockImplementation(() => {
    throw new Error("Store unavailable");
  });
  call("t3_callback", { action: "schedule", when: "milestone" });
  await vi.advanceTimersByTimeAsync(5000);
  expect(writes).toMatchObject([{ id: 10, result: { success: false } }]);
  expect(hangUps()).toEqual([]);
});

it("does not issue another hang-up or retry the callback if confirmation never arrives", async () => {
  const { call, hangUps, result, writes } = callbackHost();
  call("send_to_agent", { mode: "auto", message: "Implement and call back", callback: "done" });
  result({ ok: true, delivery: "steered", text: "Accepted" });
  await vi.advanceTimersByTimeAsync(0);
  call("end_call", {}, 11);
  expect(hangUps()).toHaveLength(1);
  expect(writes[1]).toMatchObject({ id: 11, result: { success: false } });
  await vi.advanceTimersByTimeAsync(5000);
  expect(writes[2]).toMatchObject({
    method: "thread/realtime/appendText",
    params: { text: expect.stringContaining("tap End") },
  });
  expect(hangUps()).toHaveLength(1);
});

it("keeps the handoff request and its visible result attached across a later utterance", () => {
  const { host, stdout, recordActivity } = startHost(true, async () => undefined);
  const publish = (method: string, params: object) =>
    stdout.write(JSON.stringify({ method, params: { threadId: "thread", ...params } }) + "\n");
  host.receive(
    JSON.stringify({
      type: "delegation_request",
      id: "job",
      text: "Count to five",
      afterMessageId: "voice:q",
      createdAt: "2027-01-01T10:16:35.000Z",
    }),
  );
  publish("thread/realtime/itemAdded", { item: { type: "handoff_request", handoff_id: "job" } });
  publish("turn/started", { turn: { id: "private-turn" } });
  host.receive(
    JSON.stringify({ type: "turn", id: "voice:next", role: "user", text: "Another question" }),
  );
  publish("item/completed", {
    turnId: "private-turn",
    item: { id: "secret", type: "reasoning", text: "private" },
  });
  publish("item/completed", {
    turnId: "private-turn",
    item: { id: "result", type: "agentMessage", text: "One to five." },
  });
  publish("turn/completed", { turn: { id: "private-turn", status: "completed" } });
  expect(recordActivity).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: "request",
      groupId: "job",
      text: "Count to five",
      afterMessageId: "voice:q",
    }),
  );
  expect(recordActivity).toHaveBeenCalledWith(
    expect.objectContaining({ kind: "response", groupId: "job", text: "One to five." }),
  );
  expect(recordActivity).toHaveBeenCalledWith(
    expect.objectContaining({ id: "job", kind: "request", completedAt: expect.any(String) }),
  );
  expect(JSON.stringify(recordActivity.mock.calls)).not.toContain('"private"');
});

it("keeps partial speech in a read-only worker and binds its results to one voice handoff", async () => {
  const snapshot = vi.fn(async () => ({
    threadId: ThreadId.make("synthetic"),
    running: false,
    awaitingApproval: false,
    allReplies: [{ id: "reply", text: "Build at 4:35" }],
    replies: [],
  }));
  const { stdout, writes, host, call, emit } = startHost(true, async () => undefined, {
    snapshot,
    lookup: async () => undefined,
    questions: async () => [],
    answers: async () => [],
  });
  const publish = (method: string, params: object) =>
    stdout.write(JSON.stringify({ method, params: { threadId: "thread", ...params } }) + "\n");
  const say = (delta: string) =>
    publish("thread/realtime/transcript/delta", { role: "user", delta });
  const reply = (method: string, result: object) => {
    const i = writes.findIndex((w) => w.method === method);
    expect(i, method).toBeGreaterThanOrEqual(0);
    const [w] = writes.splice(i, 1);
    stdout.write(JSON.stringify({ id: w!.id, result }) + "\n");
    return w?.params;
  };
  say("Check the build estimate");
  expect(writes.some((w) => w.method === "thread/start")).toBe(false);
  say(" while I keep talking about plans to go out to the park after lunch today.");
  expect(reply("thread/start", { thread: { id: "classifier" } })).toMatchObject({
    sandbox: "read-only",
    ephemeral: true,
    dynamicTools: [],
    config: { web_search: "disabled" },
  });
  reply("turn/start", { turn: { id: "classification" } });
  publish("item/completed", {
    threadId: "classifier",
    item: {
      type: "agentMessage",
      phase: "final_answer",
      text: JSON.stringify([{ kind: "thread", quote: "Check the build estimate" }]),
    },
  });
  publish("turn/completed", {
    threadId: "classifier",
    turn: { id: "classification", status: "completed" },
  });
  // The status joins the snapshot and the open questions, which takes several microtasks.
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(emit.mock.calls.flat().some((e) => "tool" in e)).toBe(false);
  host.receive(
    JSON.stringify({
      type: "turn",
      role: "user",
      text: "Check the build estimate while I keep talking about plans to go out to the park after lunch today.",
    }),
  );
  publish("turn/started", { turn: { id: "private-turn" } });
  call("prepared_context");
  expect(JSON.stringify(writes.at(-1)?.result)).toContain("Build at 4:35");
  call("current_thread", {}, 11);
  await Promise.resolve();
  expect(snapshot).toHaveBeenCalledTimes(1);
  publish("turn/completed", { turn: { id: "private-turn", status: "completed" } });
  call("prepared_context", {}, 12);
  expect(JSON.stringify(writes.at(-1)?.result)).not.toContain("Build at 4:35");
});

it("isolates an early code draft, rejects side effects and drops it on interruption", () => {
  const write = vi.fn<(message: object) => void>();
  const worker = voicePreparation({
    write,
    model: "test",
    servers: ["t3-code"],
    sourceRoot: "/fake",
  });
  const request = "Change the message layout in this project";
  worker.delta(request + " and while you do that I have another question about the design");
  worker.receive({ id: "prepare:1", result: { thread: { id: "plan" } } });
  worker.receive({ id: "prepare:2:turn", result: { turn: { id: "p" } } });
  const complete = (threadId: string, text: string) => {
    worker.receive({
      method: "item/completed",
      params: { threadId, item: { type: "agentMessage", text } },
    });
    worker.receive({
      method: "turn/completed",
      params: { threadId, turn: { status: "completed" } },
    });
  };
  complete(
    "plan",
    JSON.stringify([
      { kind: "code", quote: request },
      { kind: "web", quote: "an invented search" },
      { kind: "send_to_agent", quote: request },
    ]),
  );
  expect(write).toHaveBeenCalledTimes(4);
  expect(write).toHaveBeenLastCalledWith(
    expect.objectContaining({
      method: "thread/start",
      params: expect.objectContaining({
        sandbox: "read-only",
        config: expect.objectContaining({
          mcp_servers: { "t3-code": { enabled: false } },
          web_search: "disabled",
        }),
        dynamicTools: [expect.objectContaining({ name: "inspect_source" })],
      }),
    }),
  );
  worker.receive({ id: "prepare:4", result: { thread: { id: "draft" } } });
  worker.receive({ id: "prepare:5:turn", result: { turn: { id: "d" } } });
  worker.receive({
    method: "item/tool/call",
    id: 90,
    params: { threadId: "draft", tool: "send_to_agent" },
  });
  expect(write).toHaveBeenLastCalledWith({
    id: 90,
    error: expect.objectContaining({ code: -32601 }),
  });
  worker.end(request, true);
  expect(write).toHaveBeenCalledWith(
    expect.objectContaining({
      method: "turn/interrupt",
      params: { threadId: "draft", turnId: "d" },
    }),
  );
  complete("draft", "obsolete patch");
  worker.bind("later");
  expect(worker.context("later")).toBe("No preparation for this request.");
  worker.close();
});

it.each([false, true])(
  "asks the live card once and binds only the subsequent spoken answer (callback: %s)",
  async (callback) => {
    vi.useFakeTimers();
    const answer = vi.fn(async () => "answered" as const);
    const card = {
      requestId: RuntimeRequestId.make("card"),
      questions: [{ id: "mic", header: "Test", question: "Did the microphone work?", options: [] }],
    };
    const { tools, stdout, host, writes, call } = startHost(
      true,
      undefined,
      {
        snapshot: async () => ({
          threadId: ThreadId.make("bound"),
          running: true,
          awaitingApproval: false,
          allReplies: [],
          replies: [],
        }),
        lookup: async () => undefined,
        questions: async () => [card],
        answers: async () => [],
      },
      false,
      { activeRun: async () => undefined, command: vi.fn() },
      undefined,
      answer,
    );
    expect(tools).toContain("answer_question");
    const input = {
      requestId: "card",
      answers: [{ questionId: "mic", answer: "It connects now" }],
    };
    stdout.write(
      JSON.stringify({
        method: "thread/realtime/sdp",
        params: { threadId: "thread", sdp: "answer" },
      }) + "\n",
    );
    if (callback) {
      host.receive(
        JSON.stringify({
          type: "listening",
          callback,
          reason: "T3 Code has a question",
          summary: "",
        }),
      );
    }
    await vi.advanceTimersByTimeAsync(1600);
    expect(
      writes.filter((w) => w.method === "thread/realtime/appendText").map((w) => w.params),
    ).toMatchObject([{ text: expect.stringContaining(card.questions[0]!.question) }]);
    call("answer_question", input);
    await vi.advanceTimersByTimeAsync(0);
    expect(answer).not.toHaveBeenCalled();
    host.receive(
      JSON.stringify({ type: "turn", id: "voice:reply", role: "user", text: "It connects now" }),
    );
    call("current_thread", {}, 11);
    await vi.advanceTimersByTimeAsync(0);
    expect(
      JSON.parse(writes.find((w) => w.id === 11)!.result!.contentItems[0]!.text).pendingQuestions,
    ).toMatchObject([card]);
    call("answer_question", { ...input, requestId: "other" }, 12);
    call("answer_question", { ...input, answers: [null] }, 13);
    call("answer_question", input, 14);
    await vi.advanceTimersByTimeAsync(0);
    expect(answer).toHaveBeenCalledExactlyOnceWith(input);
    expect(writes.find((w) => w.id === 14)?.result?.success).toBe(true);
    expect(writes.filter((w) => [10, 12, 13].includes(w.id)).map((w) => w.result?.success)).toEqual(
      [false, false, false],
    );
  },
);

function workingHost(callbacks?: import("./codexVoice.ts").VoiceCompanion["callbacks"]) {
  vi.useFakeTimers();
  const sendMessage = vi.fn(async () => "submitted" as const);
  const onDetached = vi.fn();
  const session = startHost(
    true,
    async () => undefined,
    undefined,
    false,
    callbacks,
    undefined,
    undefined,
    sendMessage,
    onDetached,
  );
  const notify = (method: string, params: object) =>
    session.stdout.write(
      JSON.stringify({ method, params: { threadId: "thread", ...params } }) + "\n",
    );
  notify("thread/realtime/itemAdded", { item: { type: "handoff_request", handoff_id: "asked" } });
  notify("turn/started", { turn: { id: "private-turn" } });
  const complete = () =>
    notify("turn/completed", { turn: { id: "private-turn", status: "completed" } });
  return { ...session, sendMessage, onDetached, notify, complete };
}
const handoff = { mode: "auto", message: "This is a test message" };

it("finishes accepted work after hang-up and sends its handoff exactly once from the host", async () => {
  const { call, complete, emit, host, onDetached, record, sendMessage, stdin, writes } =
    workingHost();
  host.close();
  expect(stdin.writable).toBe(true);
  emit.mockClear();
  call("send_to_agent", handoff);
  call("send_to_agent", handoff);
  call("send_to_agent", handoff, 11);
  await vi.advanceTimersByTimeAsync(0);
  expect(sendMessage).toHaveBeenCalledExactlyOnceWith({
    messageId: expect.any(String),
    text: handoff.message,
    mode: "auto",
  });
  expect(writes).toContainEqual({
    id: 10,
    result: expect.objectContaining({ success: true }),
  });
  expect(record).toHaveBeenCalledWith(
    expect.objectContaining({ tool: "send_to_agent", result: "submitted" }),
  );
  expect(emit).not.toHaveBeenCalled();
  complete();
  expect(stdin.writable).toBe(false);
  await onDetached.mock.calls[0]?.[0];
  expect(onDetached).toHaveBeenCalledOnce();
});

it("saves a lookup that finishes after hang-up for the next call", () => {
  const { complete, host, notify, record } = workingHost();
  host.close();
  const item = { type: "agentMessage", id: "a", phase: "final_answer", text: "Version 3.14." };
  notify("item/completed", { turnId: "private-turn", item });
  complete();
  expect(record).toHaveBeenCalledWith({
    type: "investigation",
    id: "asked",
    result: "ready",
    detail: "Version 3.14.",
  });
});

it("stops at hang-up when the user cancelled the work", () => {
  const { host, onDetached, stdin } = workingHost();
  host.receive(JSON.stringify({ type: "delegation", id: "asked", cancelled: true }));
  host.close();
  expect(stdin.writable).toBe(false);
  expect(onDetached).not.toHaveBeenCalled();
});

it("never repeats a send the client already had at hang-up", async () => {
  const { call, host, record, sendMessage, writes } = workingHost();
  call("send_to_agent", handoff);
  host.close();
  await vi.advanceTimersByTimeAsync(0);
  expect(record).toHaveBeenCalledWith(
    expect.objectContaining({ tool: "send_to_agent", result: "unconfirmed" }),
  );
  call("send_to_agent", handoff, 11);
  await vi.advanceTimersByTimeAsync(0);
  expect(writes.find(({ id }) => id === 11)).toMatchObject({ result: { success: false } });
  expect(sendMessage).not.toHaveBeenCalled();
});

it("refuses other turns, other actions and callback research that turns to the main thread", async () => {
  const command = vi.fn((input: import("./callbackStore.ts").CallbackCommand, runId?: string) => {
    const pending = { id: "owned", when: "milestone", runId, status: "scheduled" };
    return input.action === "list" ? { callbacks: [pending] } : pending;
  });
  const { call, host, sendMessage, stdout, writes } = workingHost({
    command,
    activeRun: async () => "main",
  });
  call("t3_callback", { action: "schedule", when: "milestone", reason: "Research" }, 9);
  await vi.advanceTimersByTimeAsync(0);
  host.close();
  call("send_to_agent", handoff, 11);
  call("t3_callback", { action: "schedule", when: "delay", seconds: 5 }, 12);
  call("edit_queued_voice_message", { queuedRunId: "run", message: "Other" }, 13);
  const params = { threadId: "thread", turnId: "late", callId: "late", tool: "send_to_agent" };
  stdout.write(
    JSON.stringify({
      id: 14,
      method: "item/tool/call",
      params: { ...params, arguments: handoff },
    }) + "\n",
  );
  await vi.advanceTimersByTimeAsync(0);
  expect(writes.find(({ id }) => id === 11)).toMatchObject({ result: { success: false } });
  for (const refused of [12, 13, 14])
    expect(writes.find(({ id }) => id === refused)).toMatchObject({ error: { code: -32601 } });
  expect(sendMessage).not.toHaveBeenCalled();
});

it("stops unfinished work five minutes after hang-up and records it", () => {
  const { host, record, stdin } = workingHost();
  host.close();
  vi.advanceTimersByTime(299_999);
  expect(stdin.writable).toBe(true);
  vi.advanceTimersByTime(1);
  expect(stdin.writable).toBe(false);
  expect(record).toHaveBeenCalledWith({ type: "investigation", id: "asked", result: "stopped" });
});

it("allows one research callback when the caller disconnects before the first tool", async () => {
  const pending = { id: "owned", when: "milestone", runId: "", status: "scheduled" };
  const command = vi.fn((input: import("./callbackStore.ts").CallbackCommand, runId?: string) => {
    if (input.action === "schedule" && runId) pending.runId = runId;
    return input.action === "list" ? { callbacks: [pending] } : pending;
  });
  const { call, host, writes, sendMessage } = workingHost({
    command,
    activeRun: async () => "main",
  });
  host.close();
  const schedule = { action: "schedule", when: "milestone", reason: "Release date" };
  call("t3_callback", schedule, 11);
  call("t3_callback", schedule, 12);
  await vi.advanceTimersByTimeAsync(0);
  call("t3_callback", { action: "trigger", id: "owned", summary: "The release was today." }, 13);
  await vi.advanceTimersByTimeAsync(0);
  expect(writes.find(({ id }) => id === 11)?.result?.success).toBe(true);
  expect(writes.find(({ id }) => id === 13)?.result?.success).toBe(true);
  expect(command.mock.calls.filter(([input]) => input.action === "schedule")).toHaveLength(1);
  expect(sendMessage).not.toHaveBeenCalled();
});

it.each([1, 3])("arms one %i-second timer before ending the current call", async (seconds) => {
  const { call, command, hangUps, host } = callbackHost();
  call("t3_callback", {
    action: "schedule",
    when: "hang_up_and_call_back",
    ...(seconds === 1 ? {} : { seconds }),
  });
  expect(hangUps()).toEqual([]);
  await vi.advanceTimersByTimeAsync(0);
  expect(command).toHaveBeenCalledExactlyOnceWith(
    { action: "schedule", when: "after_hangup", seconds, requestId: "call-10" },
    "main",
  );
  expect(hangUps()).toHaveLength(1);
  host.close();
  expect(command).toHaveBeenLastCalledWith({ action: "hangup", id: "owned" });
});

it("keeps preparing a transfer when the caller asks if it is happening", async () => {
  const ring = vi.fn(() => true);
  const { say, result, emit } = transferHost(async () => ring, "iphone");
  say({ text: "Right, can you transfer this call to the desktop, please?" });
  say({ id: "next", text: "Are you doing it?" });
  await Promise.resolve();
  expect(emit).toHaveBeenCalledOnce();
  result({ callId: emit.mock.calls[0]![0].callId, ok: true, ended: true });
  expect(ring).toHaveBeenCalledOnce();
});

it("records a playback receipt with the turn it belongs to, without answering the client", () => {
  const session = startHost(true, vi.fn());
  const send = (message: object) => session.host.receive(JSON.stringify(message));
  send({ type: "turn", id: "voice:a", role: "assistant", text: "The build passed." });
  session.emit.mockClear();
  send({ type: "playback", id: "voice:a", played: true });
  expect(session.record).toHaveBeenCalledWith({ type: "playback", id: "voice:a", played: true });
  expect(session.emit).not.toHaveBeenCalled();
});

function missedHost() {
  vi.useFakeTimers();
  const result = { id: "lost", reason: "Layouts", summary: "Two layouts are ready", readyAt: "" };
  const left = [result];
  const offered = vi.fn((_ids: readonly string[]) => void left.splice(0));
  const session = startHost(true, vi.fn(), undefined, false, {
    activeRun: async () => undefined,
    command: vi.fn(() => ({ callbacks: [] })),
    undelivered: { read: () => [...left], offered },
  });
  const send = (message: object) => session.host.receive(JSON.stringify(message));
  let turn = 0;
  const say = (role: "user" | "assistant", text: string, interrupted = false) =>
    send({ type: "turn", id: `turn-${++turn}`, role, text, interrupted });
  const notify = (method: string, params: object) =>
    session.stdout.write(
      JSON.stringify({ method, params: { threadId: "thread", ...params } }) + "\n",
    );
  notify("thread/realtime/sdp", { sdp: "answer" });
  const offers = () =>
    session.writes.filter((message) => JSON.stringify(message).includes("never reached the user"));
  return { ...session, left, notify, offered, offers, say, send };
}

it("offers a missed callback result once, only after the first exchange of an ordinary call", async () => {
  const { offered, offers, say, send } = missedHost();
  send({ type: "listening" });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(offers()).toEqual([]);
  say("user", "What time is it?");
  await vi.advanceTimersByTimeAsync(60_000);
  expect(offers()).toEqual([]);
  say("assistant", "Ten past four.");
  await vi.advanceTimersByTimeAsync(4000);
  say("user", "And the date?");
  await vi.advanceTimersByTimeAsync(10_000);
  expect(offers()).toEqual([]);
  say("assistant", "The first.");
  await vi.advanceTimersByTimeAsync(4500);
  expect(offers()).toMatchObject([
    {
      method: "thread/realtime/appendText",
      params: { text: expect.stringMatching(/Only if they clearly say yes.*lost.*Layouts/) },
    },
  ]);
  // The voice model cannot leak a result it was never given.
  expect(JSON.stringify(offers())).not.toContain("Two layouts are ready");
  // Sending it does not use it up.
  expect(offered).not.toHaveBeenCalled();
  say("assistant", "I could not reach you about the layouts. Want the update?");
  expect(offered).toHaveBeenCalledExactlyOnceWith(["lost"]);
  say("user", "Later.");
  say("assistant", "Sure.");
  await vi.advanceTimersByTimeAsync(60_000);
  expect(offers()).toHaveLength(1);
});

it.each(["an answered callback", "a callback during the call", "private work", "a dropped call"])(
  "keeps a missed result for later during %s",
  async (reason) => {
    const { host, left, notify, offers, say, send } = missedHost();
    send({ type: "listening", ...(reason === "an answered callback" && { callback: true }) });
    say("user", "Hello");
    if (reason === "private work") {
      const item = { type: "message", id: "item", handoff_id: "work" };
      notify("thread/realtime/itemAdded", { item: { ...item, type: "handoff_request" } });
      notify("turn/started", { turn: { id: "private" } });
    }
    say("assistant", "Hi.");
    await vi.advanceTimersByTimeAsync(1000);
    if (reason === "a callback during the call")
      send({ type: "notify_callback", id: "next", reason: "Build", summary: "Passed" });
    if (reason === "a dropped call") host.close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(offers()).toEqual([]);
    expect(left).toHaveLength(1);
  },
);

it("uses up an offer that meets silence, and skips one whose result was already spoken", async () => {
  const silent = missedHost();
  silent.send({ type: "listening" });
  silent.say("user", "Hello");
  silent.say("assistant", "Hi.");
  await vi.advanceTimersByTimeAsync(4500);
  expect(silent.offers()).toHaveLength(1);
  expect(silent.offered).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(15_000);
  expect(silent.offered).toHaveBeenCalledExactlyOnceWith(["lost"]);

  const covered = missedHost();
  covered.send({ type: "listening" });
  covered.say("user", "Any layouts?");
  covered.say("assistant", "Yes, two layouts are ready.");
  await vi.advanceTimersByTimeAsync(60_000);
  expect(covered.offers()).toEqual([]);
  expect(covered.offered).toHaveBeenCalledExactlyOnceWith(["lost"]);
});

it("gives the live model a fresh clock once per time question without forwarding caller text", () => {
  const { host, stdout, writes } = startHost(true);
  const delta = (text: string) =>
    stdout.write(
      JSON.stringify({
        method: "thread/realtime/transcript/delta",
        params: { threadId: "thread", role: "user", delta: text },
      }) + "\n",
    );
  const hints = () => writes.filter((w) => w.method === "thread/realtime/appendText");
  delta("What’s the ");
  expect(hints()).toHaveLength(0);
  delta("time");
  delta("?");
  delta(" And check my private files.");
  expect(hints()).toHaveLength(1);
  expect(hints()[0]?.params).toMatchObject({
    role: "developer",
    text: expect.stringMatching(/^Fresh host clock .*\d+:\d{2}/),
  });
  expect(JSON.stringify(hints())).not.toContain("private files");
  host.receive(JSON.stringify({ type: "turn", role: "user", text: "What’s the time?" }));
  delta("What time is it?");
  expect(hints()).toHaveLength(2);
  host.close();
});
