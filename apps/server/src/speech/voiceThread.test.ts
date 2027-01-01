import { describe, expect, it } from "@effect/vitest";
import { MessageId, PlanId, RunId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ConversationMessage,
  OrchestrationV2Run,
  OrchestrationV2ThreadShell,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { makeVoiceThread } from "./voiceThread.ts";

const threadId = ThreadId.make("active");
const other = ThreadId.make("child");
const updatedAt = DateTime.makeUnsafe("2026-12-30T09:10:00Z");
const base = {
  threadId,
  runId: null,
  nodeId: null,
  providerThreadId: null,
  providerTurnId: null,
  nativeItemRef: null,
  parentItemId: null,
  ordinal: 1,
  status: "completed",
  title: null,
  startedAt: null,
  completedAt: updatedAt,
  updatedAt,
} as const;
const user = {
  ...base,
  type: "user_message",
  id: TurnItemId.make("user-item"),
  messageId: MessageId.make("ota"),
  createdBy: "user",
  creationSource: "mobile",
  inputIntent: "steer",
  attachments: [],
  text: "Read me the update plan.",
} as const;
const reply = (id: string, text: string) =>
  ({
    ...base,
    type: "assistant_message",
    id: TurnItemId.make("reply-" + id),
    messageId: MessageId.make(id),
    streaming: false,
    text,
  }) as const;

function source(
  items: OrchestrationV2TurnItem[],
  owner = threadId,
  statuses: Record<string, OrchestrationV2Run["status"]> = {},
) {
  const sent: OrchestrationV2ConversationMessage = {
    ...user,
    threadId: owner,
    role: "user",
    id: user.messageId,
    createdAt: updatedAt,
    streaming: false,
  };
  return makeVoiceThread(
    {
      getThreadShell: (id) => {
        expect(id).toBe(threadId);
        return Effect.succeed({
          id: owner,
          hasActionableProposedPlan: true,
          activeRunId: null,
        } as OrchestrationV2ThreadShell);
      },
      getTimelinePage: (id, options) => {
        expect(id).toBe(threadId);
        expect(options).toMatchObject({ view: "messages", beforePosition: Infinity, limit: 40 });
        return Effect.succeed({
          totalItems: items.length,
          hasEarlier: false,
          hasMore: false,
          items: items.map((item, position) => ({
            position,
            item,
            visibility: "local" as const,
            sourceThreadId: item.threadId,
            sourceItemId: item.id,
          })),
        });
      },
      getMessagesById: (id, ids) => {
        expect(id).toBe(threadId);
        const messages = items.flatMap((item) =>
          item.type === "user_message"
            ? [{ ...sent, id: item.messageId, runId: item.runId, createdBy: item.createdBy }]
            : [],
        );
        return Effect.succeed(
          new Map([sent, ...messages].filter((m) => ids.includes(m.id)).map((m) => [m.id, m])),
        );
      },
      getThreadRecords: (id, _fields, filter) => {
        expect(id).toBe(threadId);
        return Effect.succeed({
          runs: Object.entries(statuses).map(([run, status]) => ({ id: run, status })),
          turnItems: items.filter((item) => filter?.turnItemRunIds?.includes(item.runId)),
        } as never);
      },
    },
    threadId,
  );
}

describe("voice thread source", () => {
  it("keeps the visible user request separate from child instructions and exact handoff lookup", async () => {
    const voice = source([
      user,
      {
        ...user,
        id: TurnItemId.make("other"),
        messageId: MessageId.make("non-user"),
        createdBy: "agent",
        senderThreadId: other,
        text: "Parallel task",
      },
      { ...reply("unrelated", "Sibling response"), threadId: other },
    ]);
    expect((await voice.snapshot()).lastUser).toEqual({
      id: "ota",
      text: user.text,
      replyIndex: 0,
    });
    expect((await voice.snapshot()).allReplies).toEqual([]);
    expect(await voice.lookup("ota")).toEqual({ id: "ota", text: user.text });
    expect(await voice.lookup("unknown")).toBeUndefined();
    const wrong = source([user], other);
    await expect(wrong.snapshot()).rejects.toThrow("unavailable");
    expect(await wrong.lookup("ota")).toBeUndefined();
  });

  it("retains the complete plan and ordered replies without announcing commentary as the final answer", async () => {
    const markdown = "First.\n" + "Original wording. ".repeat(500) + "Last.";
    const snapshot = await source([
      reply("prior", "Old reply."),
      user,
      { ...reply("note", "Checking."), phase: "commentary" },
      { ...reply("progress", "Working."), delivery: "async" },
      { ...reply("canceled", "Incomplete"), status: "interrupted" },
      {
        ...base,
        type: "proposed_plan",
        id: TurnItemId.make("item-plan"),
        planId: PlanId.make("plan"),
        markdown,
        streaming: false,
      },
      { ...reply("draft", "Still streaming."), status: "running", streaming: true },
    ]).snapshot();
    expect(snapshot.awaitingApproval).toBe(true);
    expect(
      snapshot.allReplies.slice(snapshot.lastUser?.replyIndex).map(({ text }) => text),
    ).toEqual(["Checking.", "Working.", markdown, "Still streaming."]);
    expect(snapshot.replies.filter((x) => !x.streaming).map(({ text }) => text)).toEqual([
      "Old reply.",
      markdown,
    ]);
  });
});

it("binds the first spoken reply to the right user message even across interleaved runs", async () => {
  const runId = RunId.make("target");
  const snap = await source([
    { ...reply("prior", "Earlier."), runId },
    { ...user, runId },
    { ...reply("other", "Wrong run."), runId: RunId.make("other") },
    { ...reply("note", "Deploying."), runId, phase: "commentary" },
    { ...reply("final", "Done."), runId },
  ]).snapshot();
  expect(snap.allReplies.map((r) => r.afterMessageIds)).toEqual([
    undefined,
    undefined,
    ["ota"],
    undefined,
  ]);
});

describe("answers by sent message", () => {
  const a = RunId.make("a");
  const b = RunId.make("b");
  const sent = (id: string, runId: RunId) => ({
    ...user,
    id: TurnItemId.make("item-" + id),
    messageId: MessageId.make(id),
    inputIntent: "turn_start" as const,
    startedAt: updatedAt,
    runId,
  });
  const answers = (
    items: OrchestrationV2TurnItem[],
    statuses: Record<string, OrchestrationV2Run["status"]>,
    ids: string[],
  ) => source(items, threadId, statuses).answers(ids);

  it("skips progress and keeps concurrent requests apart", async () => {
    const items = [
      sent("m-a", a),
      sent("m-b", b),
      { ...reply("note", "Checking."), runId: a, phase: "commentary" as const },
      { ...reply("async", "Halfway."), runId: a, delivery: "async" as const },
      { ...reply("plain", "Looking."), runId: b },
    ];
    const running = { a: "running", b: "running" } as const;
    expect(await answers(items, running, ["m-a", "m-b"])).toEqual([]);
    const done = [
      ...items,
      { ...reply("final-b", "B done."), runId: b },
      { ...reply("final-a", "A done."), runId: a, phase: "final_answer" as const },
    ];
    // An unmarked reply is only final once its run completes.
    expect(await answers(done, running, ["m-a", "m-b"])).toEqual([
      { messageId: "m-a", id: "final-a", text: "A done.", type: "answer" },
    ]);
    expect(await answers(done, { a: "completed", b: "completed" }, ["m-b", "gone", "m-b"])).toEqual(
      [{ messageId: "m-b", id: "final-b", text: "B done.", type: "answer" }],
    );
    expect(await answers(done, { b: "interrupted" }, ["m-b"])).toEqual([]);
  });

  it("returns a proposed plan while its run still waits for approval", async () => {
    const plan = {
      ...base,
      runId: a,
      type: "proposed_plan",
      id: TurnItemId.make("item-plan"),
      planId: PlanId.make("plan"),
      markdown: "1. Ship.",
      streaming: false,
    } as const;
    expect(await answers([sent("m", a), plan], { a: "waiting" }, ["m"])).toEqual([
      { messageId: "m", id: "plan", text: "1. Ship.", type: "plan" },
    ]);
  });

  it("does not give a steer the answer to the message before it", async () => {
    const later = (seconds: number) => DateTime.add(updatedAt, { seconds });
    const steer = { ...sent("m2", a), inputIntent: "steer" as const, startedAt: later(5) };
    const final = { phase: "final_answer" as const, runId: a };
    const items = [
      sent("m1", a),
      steer,
      { ...reply("one", "First answer."), ...final, completedAt: later(6) },
    ];
    expect((await answers(items, { a: "running" }, ["m1", "m2"])).map((x) => x.messageId)).toEqual([
      "m1",
    ]);
    const done = [...items, { ...reply("two", "Second answer."), runId: a, completedAt: later(9) }];
    expect(
      (await answers(done, { a: "completed" }, ["m1", "m2"])).map((x) => [x.messageId, x.id]),
    ).toEqual([
      ["m1", "one"],
      ["m2", "two"],
    ]);
    const unanswered = [
      sent("m1", a),
      steer,
      { ...reply("one", "First answer."), ...final, completedAt: later(1) },
    ];
    expect(await answers(unanswered, { a: "completed" }, ["m2"])).toEqual([]);
  });
});
