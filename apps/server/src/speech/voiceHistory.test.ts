// oxlint-disable effecttsgo/node-builtin-import -- Exercise the standalone host’s existing on-disk file format.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";
import { expect, it, vi } from "vite-plus/test";
import { restoreVoiceWork, voiceWork } from "./voiceWork.ts";
import { voiceFindings } from "./voiceFindings.ts";
import { isVoiceTurn, voiceHistory } from "./voiceHistory.ts";

it("restores legacy speech, pages past newer calls and keeps diagnostics out of model input", () => {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-voice-"));
  try {
    const folder = NodePath.join(dir, "voice-companions");
    NodeFS.mkdirSync(folder);
    const hash = NodeCrypto.createHash("sha256").update("thread").digest("hex");
    const legacy = { role: "user", text: "Earlier" };
    NodeFS.writeFileSync(NodePath.join(folder, hash + ".json"), JSON.stringify([legacy]));
    const first = voiceHistory(dir, "thread");
    const turn = {
      role: "assistant" as const,
      text: "Let me check",
      id: "speech-1",
      createdAt: "2026-01-01T12:00:00.000Z",
      interrupted: true,
    };
    expect(isVoiceTurn({ ...turn, id: 42 })).toBe(false);
    expect(isVoiceTurn({ ...turn, createdAt: "invalid" })).toBe(false);
    expect(isVoiceTurn({ ...turn, interrupted: "false" })).toBe(false);
    const forged = { ...turn, tool: "send_to_agent", result: "fake", metrics: { underruns: 999 } };
    first.append(forged);
    expect(first.page({}).entries[1]).not.toHaveProperty("tool");
    expect(first.page({}).entries[1]).not.toHaveProperty("metrics");
    first.record({
      type: "tool",
      tool: "current_thread",
      result: "Authorization: Bearer verysecret",
    });
    const next = voiceHistory(dir, "thread");
    next.record({ type: "audio", metrics: { underruns: 2, token: "verysecret" } });
    expect(next.restore()[1]).toMatchObject(turn);
    expect(next.read()).toEqual([legacy, { role: "assistant", text: turn.text }]);
    const recent = next.page({ limit: 2 });
    expect(recent.entries).toMatchObject([
      { type: "tool", sessionId: first.sessionId },
      { type: "audio", sessionId: next.sessionId, metrics: { underruns: 2 } },
    ]);
    expect(JSON.stringify(recent)).not.toContain("verysecret");
    expect(recent.before).toBeTruthy();
    next.append({ role: "user", text: "new" });
    expect(next.page({ before: recent.before ?? "" }).entries).toMatchObject([legacy, turn]);
    expect(voiceHistory(dir, "other").page({}).entries).toEqual([]);
    NodeFS.writeFileSync(NodePath.join(folder, hash + ".json"), "[");
    expect(next.read().map((item) => item.text)).toEqual([turn.text, "new"]);
  } finally {
    NodeFS.rmSync(dir, { recursive: true, force: true });
  }
});

it("trims turn boundaries on restore without changing paragraphs or diagnostic records", () => {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-voice-"));
  try {
    const history = voiceHistory(dir, "main");
    const turn = {
      role: "assistant" as const,
      text: " \nFirst.\n\nSecond.\n\n\n\n\n\n",
      interrupted: true,
    };
    history.append(turn);
    expect(history.restore()).toMatchObject([{ ...turn, text: "First.\n\nSecond." }]);
    expect(history.read()).toEqual([{ role: turn.role, text: "First.\n\nSecond." }]);
    expect(history.page({}).entries).toMatchObject([turn]);
  } finally {
    NodeFS.rmSync(dir, { recursive: true, force: true });
  }
});

it("only revises a matching voice receipt and reports denied, stale and ambiguous requests", async () => {
  const { voiceReceipts } = await import("./voiceReceipts.ts");
  const seen: string[] = [];
  const queue = voiceReceipts(async ({ messageId, originalText, text }) => {
    seen.push(messageId + ":" + originalText);
    if (text === "deny") return "denied";
    if (text === "started") return "changed";
    return "edited";
  });
  queue.remember("run-a", "server-a", "first");
  queue.remember("run-b", "server-b", "second");
  expect(queue.remember("run-b", "other", "spoof")).toBe(false);
  expect((await queue.revise(undefined, "edit")).success).toBe(false);
  expect((await queue.revise("other", "edit")).success).toBe(false);
  expect((await queue.revise("run-a", "revised")).success).toBe(true);
  expect((await queue.revise("run-b", "deny")).text).toContain("not permitted");
  expect((await queue.revise("run-a", "started")).text).toContain("already started");
  expect(seen).toEqual(["server-a:first", "server-b:second", "server-a:revised"]);
});

it("looks up only the newest attributable voice handoff in this thread without replaying receipts", () => {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-voice-"));
  try {
    const first = voiceHistory(dir, "main");
    const tool = { type: "tool", tool: "send_to_agent", id: "call-1" };
    const sent = { messageId: "first", delivery: "steered" };
    first.record({ ...tool, result: sent.delivery, detail: JSON.stringify(sent) });
    const live = voiceHistory(dir, "main");
    expect(live.lastHandoff()).toEqual(sent);
    expect(voiceHistory(dir, "other").lastHandoff()).toBeUndefined();
    // A new call may reuse the same provider call ID. While pending we can't name an older send.
    live.record({ ...tool, result: "started" });
    expect(live.lastHandoff()).toBeUndefined();
    live.record({ ...tool, result: "failed" });
    expect(live.lastHandoff()).toEqual(sent);
    const queued = { messageId: "second", delivery: "queued" };
    live.record({
      ...tool,
      id: "call-2",
      result: queued.delivery,
      detail: JSON.stringify({ ...queued, queuedRunId: "run" }),
    });
    expect(live.lastHandoff()).toEqual(queued);
    const before = live.page({});
    expect(voiceHistory(dir, "main").lastHandoff()).toEqual(queued);
    expect(live.page({})).toEqual(before);
    expect(live.read()).toEqual([]);
    for (const [result, detail] of [
      ["success", "T3 steered the active coding turn."],
      ["unconfirmed", '{"delivery":"unconfirmed"}'],
      ["queued", JSON.stringify(sent)],
    ] as const) {
      live.record({ ...tool, result, detail });
      expect(live.lastHandoff()).toBeUndefined();
    }
  } finally {
    NodeFS.rmSync(dir, { recursive: true, force: true });
  }
});

it("correlates overlapping results, resumes interrupted evidence once, and suppresses cancelled work", () => {
  vi.useFakeTimers();
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-findings-"));
  try {
    const history = voiceHistory(dir, "main");
    const remind = vi.fn();
    const jobs = voiceFindings(history, [], remind);
    jobs.request("a");
    jobs.start("first");
    jobs.request("b");
    jobs.start("second");
    jobs.receipt("b", false);
    jobs.receipt("b", false);
    jobs.final("second", "Only the staging server failed");
    jobs.finish("second", "completed");
    jobs.turn({ role: "assistant", text: "Only the staging server", interrupted: true });
    jobs.receipt("a", true);
    jobs.final("first", "stale production result");
    jobs.finish("first", "completed");
    jobs.close();
    vi.advanceTimersByTime(6000);
    expect(remind).not.toHaveBeenCalled();
    const next = voiceHistory(dir, "main");
    expect(next.pendingFindings()).toEqual([{ id: "b", text: "Only the staging server failed" }]);
    expect(next.page({}).entries.filter((e) => e.result === "voice_context")).toHaveLength(1);
    const resumed = voiceFindings(next, next.pendingFindings(), remind);
    resumed.schedule();
    vi.advanceTimersByTime(4000);
    resumed.turn({ role: "user", text: "One more thing" });
    vi.advanceTimersByTime(1000);
    expect(remind).not.toHaveBeenCalled();
    vi.advanceTimersByTime(12000);
    expect(remind).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("Only the staging server failed"),
    );
    // A reminder sent into a silent call must still be available on the next connection.
    expect(voiceHistory(dir, "main").pendingFindings()).toEqual([
      { id: "b", text: "Only the staging server failed" },
    ]);
    resumed.turn({ role: "assistant", text: "The staging server failed" });
    expect(next.pendingFindings()).toEqual([]);
    resumed.close();
  } finally {
    vi.useRealTimers();
    NodeFS.rmSync(dir, { recursive: true, force: true });
  }
});

it("keeps a spoken result replayable until playback is confirmed, without repeating it unasked", () => {
  vi.useFakeTimers();
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-findings-"));
  try {
    const history = voiceHistory(dir, "main");
    const remind = vi.fn();
    const text = "The staging server failed";
    const jobs = voiceFindings(history, [{ id: "a", text }], remind);
    const unconfirmed = ["Spoken, playback unconfirmed: " + text];
    // An older client never reports playback.
    jobs.turn({ role: "assistant", id: "first", text });
    expect(jobs.pending()).toEqual(unconfirmed);
    jobs.playback("first", false);
    jobs.playback("other", true);
    vi.advanceTimersByTime(60_000);
    expect(jobs.pending()).toEqual(unconfirmed);
    expect(remind).not.toHaveBeenCalled();
    expect(voiceHistory(dir, "main").pendingFindings()).toEqual([]);

    jobs.turn({ role: "assistant", id: "replay", text });
    jobs.playback("replay", true);
    expect(jobs.pending()).toEqual([]);
    expect(history.page({}).entries.map((entry) => entry.result)).toEqual([
      "unconfirmed",
      "not_played",
      "played",
    ]);
    jobs.close();
  } finally {
    vi.useRealTimers();
    NodeFS.rmSync(dir, { recursive: true, force: true });
  }
});

it("corrects an unsupported handoff promise without recording a fake send or replaying a write", () => {
  vi.useFakeTimers();
  try {
    const record = vi.fn();
    const remind = vi.fn();
    const jobs = voiceFindings({ record }, [], remind);
    jobs.turn({ role: "assistant", text: "I’ll pass along the request for the panel." });
    vi.advanceTimersByTime(10000);
    expect(remind).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("Do not send or retry"));
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ type: "investigation", result: "missing_receipt" }),
    );
    jobs.request("resize");
    jobs.start("t");
    jobs.turn({ role: "assistant", text: "I will send the resize brief." });
    jobs.control("t", "send_to_agent");
    jobs.final("t", "Got it.");
    jobs.finish("t", "completed");
    vi.advanceTimersByTime(12000);
    expect(remind).toHaveBeenCalledTimes(1);
    expect(record).not.toHaveBeenCalledWith(expect.objectContaining({ type: "tool" }));
    jobs.close();
  } finally {
    vi.useRealTimers();
  }
});

it("restores merged work after a cold reopen, never as running and only in its own thread", () => {
  vi.useFakeTimers({ now: 1767268800000 });
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-voice-"));
  try {
    const live = voiceHistory(dir, "main");
    const anchor = { groupId: "job-1", afterMessageId: "speech-1" };
    live.recordActivity({ id: "job-1", kind: "request", text: "Check CI", ...anchor });
    live.recordActivity({
      id: "search",
      kind: "tool",
      text: "web_search",
      status: "running",
      ...anchor,
    });
    live.recordActivity({ id: "stuck", kind: "tool", text: "t3_thread_read", status: "running" });
    vi.advanceTimersByTime(5000);
    live.recordActivity({
      id: "search",
      kind: "tool",
      status: "completed",
      detail: "token=verysecret",
      messageId: "sent-1",
      groupId: "job-2",
      afterMessageId: null,
      createdAt: "2026-01-01T13:00:00.000Z",
    });
    live.recordActivity({
      id: "unknown",
      kind: "request",
      completedAt: "2026-01-01T12:00:09.000Z",
    });
    const folder = NodePath.join(dir, "voice-companions");
    const log = NodeFS.readdirSync(folder).find((name) => name.endsWith(".jsonl"));
    NodeFS.appendFileSync(NodePath.join(folder, log ?? "missing"), '\n{"entryId":"cut');

    const start = "2026-01-01T12:00:00.000Z";
    const end = "2026-01-01T12:00:05.000Z";
    const reopened = voiceHistory(dir, "main");
    expect(reopened.restoreActivity()).toEqual([
      {
        id: "job-1",
        kind: "request",
        text: "Check CI",
        ...anchor,
        createdAt: start,
        completedAt: end,
      },
      {
        id: "search",
        kind: "tool",
        text: "web_search",
        status: "completed",
        detail: "token=[redacted]",
        messageId: "sent-1",
        ...anchor,
        createdAt: start,
        completedAt: end,
      },
      {
        id: "stuck",
        kind: "tool",
        text: "t3_thread_read",
        status: "interrupted",
        createdAt: start,
        completedAt: start,
      },
    ]);
    expect(reopened.page({}).entries).toEqual([]);
    expect(voiceHistory(dir, "other").restoreActivity()).toEqual([]);
  } finally {
    vi.useRealTimers();
    NodeFS.rmSync(dir, { recursive: true, force: true });
  }
});

it("keeps the newest work within limits without losing a job's first row or any speech", () => {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-voice-"));
  try {
    const history = voiceHistory(dir, "main");
    history.append({ role: "user", text: "Hi" });
    history.recordActivity({ id: "old", kind: "request", text: "Old job", groupId: "old" });
    history.recordActivity({ id: "big", kind: "request", text: "Big job", groupId: "big" });
    for (let index = 0; index < 250; index++)
      history.recordActivity({ id: "t" + index, kind: "tool", text: "tool", groupId: "big" });
    const many = history.restoreActivity();
    expect(many).toHaveLength(200);
    expect(many[0]?.id).toBe("big");
    expect(many.at(-1)?.id).toBe("t249");
    for (let index = 0; index < 250; index++)
      history.recordActivity({ id: "r" + index, kind: "request", text: "x".repeat(6000) });
    const large = history.restoreActivity();
    expect(large.at(-1)?.id).toBe("r249");
    expect(Buffer.byteLength(JSON.stringify(large))).toBeLessThan(65000);
    expect(history.restore()).toMatchObject([{ text: "Hi" }]);
  } finally {
    NodeFS.rmSync(dir, { recursive: true, force: true });
  }
});

it("saves a joined request as ending with the turn it joined, and leaves another turn's request open", () => {
  const recordActivity = vi.fn();
  const work = voiceWork({ recordActivity, restoreActivity: () => [] }, vi.fn());
  const ended = () => {
    const ids = recordActivity.mock.calls.flatMap(([item]) => (item.completedAt ? [item.id] : []));
    recordActivity.mockClear();
    return ids;
  };
  work.request("task", "Task", null, undefined);
  work.start("turn-task", "task");
  work.request("other", "Other", null, undefined);
  work.start("turn-other", "other");
  // The provider adds this to a running turn, so no turn ever starts for it.
  work.request("joined", "Send it", null, undefined);
  work.finish("turn-task");
  expect(ended()).toEqual(["task", "joined"]);
  work.finish("turn-other");
  expect(ended()).toEqual(["other"]);
});

it("joins a reply after hang-up to the saved request, never the next spoken question", async () => {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-voice-"));
  try {
    const first = voiceHistory(dir, "thread");
    const work = voiceWork(first, vi.fn());
    first.append({ role: "user", text: "Ask for the count", id: "voice:q" });
    work.request("job", "Count to five", "voice:q", "2027-01-01T10:16:35.000Z");
    work.start("turn", "job");
    work.visible({
      type: "delegate",
      kind: "tool",
      id: "tool",
      groupId: "turn",
      text: "send_to_agent",
      status: "completed",
    });
    work.handedOff("turn", "sent", "Count to five");
    work.finish("turn");
    first.append({ role: "user", text: "Next question", id: "voice:next" });
    const reply = {
      messageId: "sent",
      id: "final",
      text: "One, two, three, four, five.",
      type: "answer",
    } as const;
    const answers = vi.fn(async () => [reply]);
    const restored = await restoreVoiceWork(voiceHistory(dir, "thread"), { answers });
    expect(answers).toHaveBeenCalledWith(["sent"]);
    expect(restored.map((row) => [row.groupId, row.kind, row.text])).toEqual([
      ["job", "request", "Count to five"],
      ["job", "tool", "send_to_agent"],
      ["job", "response", reply.text],
    ]);
    expect(restored[0]?.afterMessageId).toBe("voice:q");
    expect(await restoreVoiceWork(voiceHistory(dir, "other"), { answers })).toEqual([]);
    work.answered(reply);
    work.answered(reply);
    const again = await restoreVoiceWork(voiceHistory(dir, "thread"), { answers });
    expect(again.filter((row) => row.kind === "response")).toHaveLength(1);
    expect(answers).toHaveBeenCalledTimes(1);
  } finally {
    NodeFS.rmSync(dir, { recursive: true, force: true });
  }
});

it("surfaces a finished lookup at a pause during unrelated work without retrying a send", () => {
  vi.useFakeTimers();
  try {
    const remind = vi.fn();
    const jobs = voiceFindings({ record: vi.fn() }, [], remind);
    jobs.start("browser");
    jobs.final("browser", "Access to Dia was denied.");
    jobs.finish("browser", "completed");
    jobs.start("repository");
    jobs.turn({ role: "assistant", text: "I’ll send the report." });
    vi.advanceTimersByTime(15000);
    expect(remind).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("Access to Dia was denied."),
    );
    jobs.close();
  } finally {
    vi.useRealTimers();
  }
});
