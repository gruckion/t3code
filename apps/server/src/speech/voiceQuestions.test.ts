// oxlint-disable effecttsgo/node-builtin-import -- The test reopens the real local call history.
import { RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2RuntimeRequest,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it, onTestFinished, vi } from "vite-plus/test";
import { voiceHistory } from "./voiceHistory.ts";
import { asksForSecret, makeVoiceQuestions, type VoiceQuestion } from "./voiceQuestions.ts";
import { createVoiceReader } from "./voiceReader.ts";

const threadId = ThreadId.make("bound");
const ask = (id: string, question: string, labels: string[] = []): VoiceQuestion => ({
  requestId: RuntimeRequestId.make(id),
  questions: [
    {
      id: "0",
      header: "Question",
      question,
      options: labels.map((label) => ({ label, description: label })),
    },
  ],
});
const colour = ask("colour", "Which colour should the button be?", ["Red", "Blue"]);
const name = ask("name", "What should we call the release?");

function call(open: VoiceQuestion[], history?: ReturnType<typeof voiceHistory>) {
  vi.useFakeTimers();
  const speak = vi.fn<(text: string) => void>();
  const allReplies: Array<{ id: string; text: string }> = [];
  const reader = createVoiceReader(
    {
      snapshot: async () => ({
        threadId,
        running: true,
        awaitingApproval: false,
        allReplies,
        replies: [],
      }),
      answers: async () => [],
      lookup: async () => undefined,
      questions: async () => [...open],
    },
    history,
    speak,
  );
  onTestFinished(() => {
    reader.close();
    vi.useRealTimers();
  });
  reader.start();
  return { reader, speak, allReplies };
}

it("offers only open async questions of its own thread, and reads a card once", async () => {
  const rows = [
    { id: "ok", kind: "user_input", mode: "message", item: "message" },
    // A restart moves a blocking question, which may be a secret, to "message" without this mark.
    { id: "recovered", kind: "user_input", mode: "message" },
    { id: "blocking", kind: "user_input", mode: "live" },
    { id: "approval", kind: "command", mode: "live" },
    { id: "secret", kind: "user_input", mode: "message", item: "message" },
  ];
  const getThreadRecords = vi.fn((id: ThreadId, fields: readonly string[], filter?: object) => {
    expect(id).toBe(threadId);
    if (fields.includes("runtimeRequests"))
      return Effect.succeed({
        runtimeRequests: rows.map(
          (row) =>
            ({
              id: row.id,
              kind: row.kind,
              status: "pending",
              responseCapability: { type: row.mode },
            }) as unknown as OrchestrationV2RuntimeRequest,
        ),
      });
    expect(filter).toMatchObject({ turnItemRequestIds: ["ok", "recovered", "secret"] });
    return Effect.succeed({
      turnItems: rows.map(
        (row) =>
          ({
            type: "user_input_request",
            threadId,
            requestId: row.id,
            questions:
              row.id === "secret" ? ask("s", "Paste your API key.").questions : name.questions,
            ...(row.item ? { responseMode: row.item } : {}),
          }) as unknown as OrchestrationV2TurnItem,
      ),
    });
  });
  const read = makeVoiceQuestions({ getThreadRecords: getThreadRecords as never }, threadId);
  const expected = [{ requestId: "ok", questions: name.questions }];
  expect(await read()).toEqual(expected);
  expect(await read()).toEqual(expected);
  expect(getThreadRecords).toHaveBeenCalledTimes(3);
  rows.splice(0);
  expect(await read()).toEqual([]);
});

it.each([
  ["Please enter the password for staging", true],
  ["What's your GitHub token?", true],
  ["Send me the verification code", true],
  ["What is the maximum number of tokens per request?", false],
  ["Which type of token should the parser emit?", false],
])("keeps a typed credential request on screen: %s", (question, secret) => {
  expect(asksForSecret(ask("q", question).questions)).toBe(secret);
});

it("asks a choice and then a free-text question, each once, and only when the line is free", async () => {
  const open = [colour];
  const { reader, speak } = call(open);
  reader.activity(true);
  await vi.advanceTimersByTimeAsync(5000);
  expect(speak).not.toHaveBeenCalled();
  reader.activity(false);
  // Someone is still talking.
  await vi.advanceTimersByTimeAsync(1000);
  reader.speaking();
  await vi.advanceTimersByTimeAsync(1000);
  expect(speak).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1000);
  expect(speak).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining('"choices":["Red","Blue"]'),
  );
  open.push(name);
  await vi.advanceTimersByTimeAsync(5000);
  expect(speak).toHaveBeenCalledTimes(1);
  expect(reader.presentedQuestion("colour")).toBe(true);
  expect(reader.presentedQuestion("name")).toBe(false);
  reader.turn({
    role: "assistant",
    text: "Which colour should the button be? Red or blue?",
  });
  await vi.advanceTimersByTimeAsync(5000);
  expect(speak).toHaveBeenCalledTimes(2);
  expect(speak).toHaveBeenLastCalledWith(expect.stringContaining("What should we call"));
  reader.speaking("assistant");
  await vi.advanceTimersByTimeAsync(120_000);
  expect(speak).toHaveBeenCalledTimes(2);
});

it("lets the user interrupt a question without repeating it or pausing later replies", async () => {
  const { reader, speak, allReplies } = call([colour]);
  await reader.act("watch_each");
  await vi.advanceTimersByTimeAsync(2000);
  expect(speak).toHaveBeenCalledTimes(1);
  allReplies.push({ id: "reply", text: "The build passed." });
  await vi.advanceTimersByTimeAsync(5000);
  expect(speak).toHaveBeenCalledTimes(1);
  reader.turn({ role: "user", text: "Blue." });
  reader.turn({ role: "assistant", text: "Which colour should", interrupted: true });
  await vi.advanceTimersByTimeAsync(5000);
  expect(speak).toHaveBeenCalledTimes(2);
  expect(speak).toHaveBeenLastCalledWith(expect.stringContaining("The build passed."));
});

it("waits for a reply being read, and skips a question answered on screen meanwhile", async () => {
  const open: VoiceQuestion[] = [];
  const { reader, speak, allReplies } = call(open);
  await reader.act("watch_each");
  allReplies.push({ id: "reply", text: "The build passed." });
  await vi.advanceTimersByTimeAsync(2000);
  open.push(colour, name);
  await vi.advanceTimersByTimeAsync(5000);
  expect(speak).toHaveBeenCalledTimes(1);
  open.shift();
  reader.turn({ role: "assistant", text: "The build passed." });
  await vi.advanceTimersByTimeAsync(5000);
  expect(speak).toHaveBeenCalledTimes(2);
  expect(speak).toHaveBeenLastCalledWith(expect.stringContaining("What should we call"));
});

it("asks again in the next call only if the user never heard the question", async () => {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-voice-questions-"));
  onTestFinished(() => NodeFS.rmSync(dir, { recursive: true }));
  const next = () => call([colour], voiceHistory(dir, threadId));
  const dropped = next();
  await vi.advanceTimersByTimeAsync(2000);
  expect(dropped.speak).toHaveBeenCalledTimes(1);
  dropped.reader.close();
  const heard = next();
  await vi.advanceTimersByTimeAsync(2000);
  expect(heard.speak).toHaveBeenCalledTimes(1);
  heard.reader.turn({ role: "assistant", text: "Which colour should the button be?" });
  heard.reader.close();
  expect(vi.getTimerCount()).toBe(0);
  const transferred = next();
  await vi.advanceTimersByTimeAsync(5000);
  expect(transferred.speak).not.toHaveBeenCalled();
});

const asks = (speak: ReturnType<typeof call>["speak"]) => speak.mock.calls.length;

it("asks again when the assistant stays silent, but not without end", async () => {
  const open = [colour];
  const { reader, speak } = call(open);
  await vi.advanceTimersByTimeAsync(2000);
  expect(asks(speak)).toBe(1);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(asks(speak)).toBe(2);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(asks(speak)).toBe(2);
  // The assistant answers the returning user without asking the open question.
  reader.turn({ role: "user", text: "Sorry, I am back." });
  reader.speaking("assistant");
  reader.turn({ role: "assistant", text: "Welcome back." });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(asks(speak)).toBe(3);
  await vi.advanceTimersByTimeAsync(120_000);
  reader.turn({ role: "user", text: "Hello?" });
  await vi.advanceTimersByTimeAsync(120_000);
  expect(asks(speak)).toBe(3);
});

it.each([
  [
    "answers it on screen",
    (_reader: ReturnType<typeof call>["reader"], open: VoiceQuestion[]) => void open.pop(),
  ],
  [
    "hears the assistant start it",
    (reader: ReturnType<typeof call>["reader"]) => reader.speaking("assistant"),
  ],
  [
    "asks for it and hears it quoted",
    (reader: ReturnType<typeof call>["reader"]) => {
      reader.turn({ role: "user", text: "What did it ask me?" });
      reader.turn({ role: "assistant", text: "It asked: “Which colour should the button be?”" });
    },
  ],
])("does not ask again after the user %s", async (_name, act) => {
  const open = [colour];
  const { reader, speak } = call(open);
  await vi.advanceTimersByTimeAsync(2000);
  act(reader, open);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(asks(speak)).toBe(1);
});

it("holds a question after a request to stop speaking until the user says something else", async () => {
  const { reader, speak } = call([colour]);
  reader.speaking("user", "Please stop ");
  reader.speaking("user", "talking");
  await vi.advanceTimersByTimeAsync(60_000);
  reader.turn({ role: "user", text: "Please stop talking." });
  reader.turn({ role: "user", text: "Um." });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(asks(speak)).toBe(0);
  reader.turn({ role: "user", text: "Okay, go on." });
  await vi.advanceTimersByTimeAsync(5000);
  expect(asks(speak)).toBe(1);
});

it("records a full readout, a cut one, and none for a card answered on screen", async () => {
  const results = async (text: string, answered = false) => {
    const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-voice-questions-"));
    onTestFinished(() => NodeFS.rmSync(dir, { recursive: true }));
    const history = voiceHistory(dir, threadId);
    const open = [colour];
    const { reader } = call(open, history);
    await vi.advanceTimersByTimeAsync(2000);
    if (answered) open.pop();
    await vi.advanceTimersByTimeAsync(30_000);
    reader.turn({ role: "assistant", text });
    reader.close();
    return history
      .page({})
      .entries.flatMap(({ tool, result }) =>
        tool === "ask_question" && result !== "requested" ? [result] : [],
      );
  };
  expect(await results("Which colour should the button be? Red or blue?")).toEqual(["heard"]);
  const cut = "Which colour should the button be? The choices were: red, or—";
  expect(await results(cut)).toEqual(["partial"]);
  expect(await results(cut, true)).toEqual([]);
});

it("stops offering a card for a spoken answer once it is answered on screen", async () => {
  const open = [colour];
  const { reader } = call(open);
  await vi.advanceTimersByTimeAsync(2000);
  reader.turn({ role: "user", text: "Blue." });
  // The assistant is working, so no poll runs.
  reader.activity(true);
  expect(JSON.parse(await reader.status()).pendingQuestions).toMatchObject([
    { requestId: "colour" },
  ]);
  open.pop();
  expect(JSON.parse(await reader.status()).pendingQuestions).toBeUndefined();
});
