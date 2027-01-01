// oxlint-disable effecttsgo/node-builtin-import -- Exercise the standalone host’s existing on-disk file format.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";
import { expect, it, vi } from "vite-plus/test";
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
    resumed.turn({ role: "assistant", text: "The staging server failed" });
    expect(next.pendingFindings()).toEqual([]);
    resumed.close();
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
