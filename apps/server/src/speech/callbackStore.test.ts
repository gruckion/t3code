// oxlint-disable effecttsgo/node-builtin-import -- Exercise the standalone voice host's file store.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { AuthSessionId } from "@t3tools/contracts/baseSchemas";
import { voiceCallbacks } from "./voiceCallbacks.ts";
import { callbackDelivery } from "./callbackDelivery.ts";
import { callbackStore, type CallbackCommand } from "./callbackStore.ts";

let dir: string;
let store: ReturnType<typeof callbackStore>;
const start = Date.parse("2026-12-01T12:00:00Z");

beforeEach(() => {
  dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-callbacks-"));
  vi.useFakeTimers({ now: start });
  store = callbackStore(dir);
});

afterEach(() => {
  vi.useRealTimers();
  NodeFS.rmSync(dir, { recursive: true, force: true });
});

function schedule(when: CallbackCommand["when"] & string, options: Partial<CallbackCommand> = {}) {
  const receipt = store.command("a", { action: "schedule", when, ...options }, "run") as {
    id: string;
  };
  return receipt.id;
}

async function restart() {
  vi.resetModules();
  store = (await import("./callbackStore.ts")).callbackStore(dir);
}

it("persists the original deadlines across retries, hangups and restarts", async () => {
  expect(callbackStore(NodePath.join(dir, "."))).toBe(store);
  const options = { seconds: 10, reason: "Check in", requestId: "one" };
  const timer = schedule("delay", options);
  const hangup = schedule("after_hangup", { seconds: 10 });
  const absolute = schedule("at", { at: "2026-12-01T13:00:20+01:00" });
  expect(NodeFS.readdirSync(dir)).toHaveLength(1);
  const file = NodePath.join(dir, NodeFS.readdirSync(dir)[0]!);
  expect(NodeFS.statSync(file).mode & 0o777).toBe(0o600);
  vi.setSystemTime(start + 5_000);
  store.command("b", { action: "hangup" });
  await restart();
  expect(schedule("delay", options)).toBe(timer);
  store.command("a", { action: "hangup" });
  vi.setSystemTime(start + 10_000);
  store.command("a", { action: "hangup" });
  expect(store.due()).toEqual([{ id: timer, threadId: "a", reason: "Check in", summary: "" }]);
  expect(store.claim(timer, "mine")).toBe(true);
  vi.setSystemTime(start + 15_000);
  expect(store.due().map((call) => call.id)).toEqual([hangup]);
  vi.setSystemTime(start + 20_000);
  expect(store.due().map((call) => call.id)).toEqual([hangup, absolute]);
});

it("matches the thread and run and never infers a milestone or completion from a blocker", () => {
  const done = schedule("done");
  const blocked = schedule("blocked");
  const first = schedule("done_or_blocked");
  const milestone = schedule("milestone");
  const other = schedule("done", { runId: "other" });
  store.signal("b", "run", "done", "Wrong thread");
  store.signal("a", "unknown", "done", "Wrong run");
  expect(store.due()).toEqual([]);
  store.signal("a", "run", "blocked", "Need access");
  store.signal("a", "run", "done", "Finished");
  store.signal("a", "run", "done", "Duplicate");
  expect(store.due().map(({ id, summary }) => [id, summary])).toEqual([
    [done, "Finished"],
    [blocked, "Need access"],
    [first, "Need access"],
  ]);
  expect(() =>
    store.command("b", { action: "trigger", id: milestone, summary: "Wrong" }),
  ).toThrow();
  store.command("a", { action: "trigger", id: milestone, summary: "Two options" });
  store.signal("a", "other", "failed", "Error");
  expect(store.due()).toContainEqual(
    expect.objectContaining({ id: milestone, summary: "Two options" }),
  );
  expect(store.claim(other, "mine")).toBe(false);
});

it("suppresses still-running checks after the bound work ends", () => {
  for (const runId of ["done", "blocked", "failed", "active"]) {
    schedule("still_running", { seconds: 30, runId, reason: runId });
  }
  for (const kind of ["done", "blocked", "failed"] as const) store.signal("a", kind, kind, kind);
  vi.setSystemTime(start + 30_000);
  expect(store.due().map((call) => call.reason)).toEqual(["active"]);
});

it("scopes edits, cancellation and deduplication to one thread", () => {
  const id = schedule("delay", { seconds: 5 });
  expect(schedule("delay", { seconds: 5 })).toBe(id);
  expect(store.command("b", { action: "list" })).toEqual({ callbacks: [] });
  expect(() => store.command("b", { action: "cancel", id })).toThrow();
  expect(() => store.command("b", { action: "update", id, seconds: 2 })).toThrow();
  const edit = { action: "update", id, seconds: 10, requestId: "edit" } as const;
  store.command("a", edit);
  vi.setSystemTime(start + 5_000);
  store.command("a", edit);
  store.command("a", { action: "update", id, reason: "Updated" });
  expect(store.claim(id, "mine")).toBe(false);
  vi.setSystemTime(start + 10_000);
  expect(store.due()).toMatchObject([{ id, reason: "Updated" }]);
  store.command("a", { action: "cancel", id });
  store.command("a", { action: "cancel", id });
  expect(store.claim(id, "mine")).toBe(false);
  expect(store.due()).toEqual([]);
});

it("allows one durable claim and ignores foreign, late and out-of-order reports", async () => {
  const id = schedule("delay", { seconds: 1, requestId: "call" });
  vi.setSystemTime(start + 1_000);
  expect(store.claim(id, "mine")).toBe(true);
  await restart();
  expect(store.claim(id, "mine")).toBe(false);
  expect(store.claim(id, "other")).toBe(false);
  store.report(id, "other", "declined");
  store.report(id, "mine", "connected");
  store.report(id, "mine", "ringing");
  expect(store.command("a", { action: "list" })).toMatchObject({
    callbacks: [{ id, status: "connected" }],
  });
  store.report(id, "mine", "spoken");
  store.report(id, "mine", "failed");
  expect(schedule("delay", { seconds: 1, requestId: "call" })).toBe(id);
  expect(store.command("a", { action: "list" })).toMatchObject({
    callbacks: [{ id, status: "spoken" }],
  });
  expect(store.due()).toEqual([]);
});

it("expires stale offers and abandoned claims without redialling", async () => {
  const first = schedule("delay", { seconds: 1 });
  const second = schedule("delay", { seconds: 2 });
  vi.setSystemTime(start + 1_000);
  expect(store.claim(first, "mine")).toBe(true);
  vi.setSystemTime(start + 3_600_000);
  await restart();
  expect(store.due()).toEqual([]);
  expect(store.claim(second, "mine")).toBe(false);
  expect(store.command("a", { action: "list" })).toMatchObject({
    callbacks: [
      { id: first, status: "missed" },
      { id: second, status: "expired" },
    ],
  });
});

it("rejects invalid requests without scheduling a call", () => {
  for (const command of [
    { action: "schedule", when: "done" },
    { action: "schedule", when: "delay", seconds: -1 },
    { action: "schedule", when: "after_hangup", seconds: Number.NaN },
    { action: "schedule", when: "at", at: "2026-12-01T13:00" },
    { action: "schedule", when: "at", at: "2025-01-01T00:00:00Z" },
    { action: "schedule", when: "at", at: "2027-02-30T00:00:00Z" },
    { action: "schedule", when: "never" },
    { action: "trigger" },
  ])
    expect(() => store.command("a", command as CallbackCommand)).toThrow();
  expect(store.command("a", { action: "list" })).toEqual({ callbacks: [] });
});

it("waits for hangup after converting a running timer and retries the same hangup receipt", () => {
  const id = schedule("delay", { seconds: 1 });
  store.command("a", { action: "update", id, when: "after_hangup", seconds: 5 });
  vi.setSystemTime(start + 10_000);
  expect(store.due()).toEqual([]);
  const disconnect = { action: "hangup", requestId: "disconnect" } as const;
  const armed = store.command("a", disconnect);
  vi.setSystemTime(start + 11_000);
  expect(store.command("a", disconnect)).toEqual(armed);
  vi.setSystemTime(start + 15_000);
  expect(store.due()).toMatchObject([{ id }]);
});

it("never reuses a retry receipt to acknowledge cancelling a different callback", () => {
  const first = schedule("done");
  const second = schedule("blocked");
  store.command("a", { action: "cancel", id: first, requestId: "same" });
  expect(() => store.command("a", { action: "cancel", id: second, requestId: "same" })).toThrow();
  store.signal("a", "run", "failed", "No provider");
  expect(store.due()).toMatchObject([{ id: second, summary: "Run failed. No provider" }]);
});

it("rolls back a claim if the atomic rename fails", () => {
  const id = schedule("delay", { seconds: 1 });
  vi.setSystemTime(start + 1_000);
  expect(store.due()).toMatchObject([{ id }]);
  const file = NodePath.join(dir, NodeFS.readdirSync(dir)[0]!);
  NodeFS.renameSync(file, file + ".original");
  NodeFS.mkdirSync(file);
  expect(() => store.claim(id, "mine")).toThrow();
  NodeFS.rmdirSync(file);
  NodeFS.renameSync(file + ".original", file);
  expect(NodeFS.readdirSync(dir)).toHaveLength(1);
  expect(store.claim(id, "mine")).toBe(true);
});

it("exposes only live run conditions for reconciliation, including due still-running checks", () => {
  const done = schedule("done");
  const active = schedule("still_running", { seconds: 5, runId: "ongoing" });
  schedule("milestone");
  schedule("delay", { seconds: 10 });
  vi.setSystemTime(start + 5_000);
  expect(store.bound()).toEqual([
    { id: done, threadId: "a", runId: "run" },
    { id: active, threadId: "a", runId: "ongoing" },
  ]);
  store.signal("a", "run", "done", "Finished");
  store.signal("a", "ongoing", "done", "Done too");
  expect(store.bound()).toEqual([]);
  expect(store.due()).toMatchObject([{ id: done }]);
});

it("restores context on a push wake only for the claiming device during delivery", async () => {
  const id = schedule("done");
  store.signal("a", "run", "done", "Build verified");
  const [call] = store.due();
  expect(store.claimed(id, "mine")).toBeUndefined();
  expect(store.claim(id, "mine")).toBe(true);
  await restart();
  expect(store.claimed(id, "other")).toBeUndefined();
  expect(store.claimed(id, "mine")).toEqual(call);
  store.report(id, "mine", "answered");
  expect(store.claimed(id, "mine")).toEqual(call);
  store.report(id, "mine", "spoken");
  expect(store.claimed(id, "mine")).toBeUndefined();
});

it("arms only the specified callback when a Live Voice session disconnects", () => {
  const first = schedule("after_hangup", { seconds: 5, reason: "One call" });
  const second = schedule("after_hangup", { seconds: 5, reason: "Another call" });
  expect(() => store.command("b", { action: "hangup", id: first })).toThrow();
  store.command("a", { action: "hangup", id: first });
  vi.setSystemTime(start + 5_000);
  expect(store.due().map((call) => call.id)).toEqual([first]);
  expect(store.claim(second, "mine")).toBe(false);
});

it("delivers a planning milestone to one phone and keeps the claimed context session-scoped", () => {
  const id = schedule("milestone", { reason: "Compare layouts" });
  const session = AuthSessionId.make("paired");
  const deviceId = "phone";
  const receiver = callbackDelivery(dir);
  const due = () => receiver.handle(session, { action: "due", deviceId });
  expect(due()).toMatchObject({ callbacks: [] });
  const summary = "Two layouts are ready";
  store.command("a", { action: "trigger", id, summary });
  expect(due()).toMatchObject({ callbacks: [{ id, threadId: "a", summary }] });
  const claim = { action: "claim", id, deviceId } as const;
  expect(receiver.handle(session, claim)).toMatchObject({
    claimed: true,
    callback: { id, summary },
  });
  expect(receiver.handle(session, claim)).toEqual({ ok: true, claimed: false });
  const report = { action: "report", id, deviceId, status: "connected" } as const;
  expect(receiver.handle(AuthSessionId.make("other"), report)).toEqual({ ok: false });
  expect(receiver.handle(session, report)).toEqual({ ok: true });
  vi.advanceTimersByTime(11 * 60_000);
  expect(store.command("a", { action: "list" })).toMatchObject({
    callbacks: [{ id, status: "connected" }],
  });
  expect(due()).toMatchObject({ callbacks: [] });
});

it("reserves a fresh phone for exactly one transfer after the source hangs up", () => {
  const session = AuthSessionId.make("phone");
  const other = AuthSessionId.make("other");
  const receiver = callbackDelivery(dir, undefined, false);
  const due = { action: "due", deviceId: "a" } as const;
  expect(store.preparePhoneTransfer("thread")).toBeUndefined();
  receiver.handle(session, due);
  expect(store.isCurrentPhone(other)).toBe(false);
  expect(store.isCurrentPhone(session)).toBe(true);
  const commit = store.preparePhoneTransfer("thread")!;
  expect(receiver.handle(session, due)).toMatchObject({ callbacks: [] });
  expect(commit()).toBe(true);
  expect(commit()).toBe(false);
  const { callbacks } = receiver.handle(session, due);
  expect(callbacks).toEqual([expect.objectContaining({ threadId: "thread" })]);
  expect(receiver.handle(other, due)).toMatchObject({ callbacks: [] });
  const claim = { action: "claim", deviceId: "a", id: callbacks![0]!.id } as const;
  expect(receiver.handle(other, claim)).toMatchObject({ claimed: false });
  expect(receiver.handle(session, claim)).toMatchObject({ claimed: true });
  expect(receiver.handle(session, claim)).toMatchObject({ claimed: false });
  const expired = store.preparePhoneTransfer("thread")!;
  vi.advanceTimersByTime(8000);
  expect(expired()).toBe(false);
  expect(store.preparePhoneTransfer("thread")).toBeUndefined();
  receiver.handle(session, due);
  store.preparePhoneTransfer("thread")!();
  vi.advanceTimersByTime(30000);
  expect(receiver.handle(session, due)).toMatchObject({ callbacks: [] });
});

function privateResearch() {
  return voiceCallbacks({
    activeRun: async () => "main",
    command: (input, runId) => store.command("a", input, runId),
  });
}

it("allows only the originating private researcher to finish a milestone after hang-up", async () => {
  const voice = privateResearch();
  const other = privateResearch();
  const main = schedule("milestone", { runId: "main" });
  const request = { action: "schedule", when: "milestone", reason: "Research headlines" } as const;
  const scheduled = await voice.run(request, "research");
  const id = scheduled?.event?.id;
  expect.assert(id);
  expect(scheduled?.receipt).toMatchObject({ runId: expect.any(String), status: "scheduled" });
  expect(scheduled?.receipt).not.toMatchObject({ runId: "main" });
  expect(voice.hasPendingResearch()).toBe(true);
  await other.run({ action: "list" }, "list");
  const trigger = { action: "trigger", id, summary: "The findings are ready." } as const;
  await expect(other.run(trigger, "foreign")).rejects.toThrow();
  await expect(
    other.run({ action: "update", id, when: "delay", seconds: 1 }, "timer"),
  ).rejects.toThrow();
  await expect(voice.run({ ...trigger, id: main }, "main")).rejects.toThrow();
  await expect(
    voice.run({ action: "update", id: main, when: "milestone" }, "edit"),
  ).rejects.toThrow();
  await expect(voice.run({ ...trigger, summary: "" }, "empty")).rejects.toThrow();
  expect(store.due()).toEqual([]);
  voice.close(vi.fn());
  expect(await voice.run(request, "late")).toBeUndefined();
  expect(await voice.run({ action: "cancel", id }, "cancel")).toBeUndefined();
  expect(await voice.run({ action: "list" }, "read")).toBeUndefined();
  expect(await voice.run(trigger, "finish")).toMatchObject({ receipt: { id, status: "ready" } });
  expect(voice.hasPendingResearch()).toBe(false);
  expect(await voice.run(trigger, "again")).toBeUndefined();
  expect(store.due()).toEqual([expect.objectContaining({ id, summary: trigger.summary })]);
});

it("abandons only outstanding private research and preserves the requested hang-up timer", async () => {
  const voice = privateResearch();
  const task = await voice.run({ action: "schedule", when: "milestone" }, "private");
  const id = task?.event?.id;
  expect.assert(id);
  const timer = await voice.run({ action: "schedule", when: "after_hangup", seconds: 5 }, "timer");
  voice.close(vi.fn());
  voice.abandonResearch();
  expect(voice.hasPendingResearch()).toBe(false);
  expect(await voice.run({ action: "trigger", id, summary: "Late" }, "late")).toBeUndefined();
  expect(store.command("a", { action: "list" })).toMatchObject({
    callbacks: [{ id, status: "cancelled" }, { status: "scheduled" }],
  });
  vi.advanceTimersByTime(5000);
  expect(store.due()).toEqual([expect.objectContaining({ id: timer?.event?.id })]);
});

it("cannot revive research cancelled outside the call", async () => {
  const voice = privateResearch();
  const task = await voice.run({ action: "schedule", when: "milestone" }, "private");
  const id = task?.event?.id;
  expect.assert(id);
  store.command("a", { action: "cancel", id });
  await expect(voice.run({ action: "trigger", id, summary: "Late" }, "late")).rejects.toThrow();
  expect(voice.hasPendingResearch()).toBe(false);
  expect(store.due()).toEqual([]);
});

it("never guesses a private callback across turns, conflicting ids or ambiguous requests", async () => {
  const voice = privateResearch();
  const request = { action: "schedule", when: "milestone", reason: "First" } as const;
  const first = await voice.run(request, "one", "turn");
  const id = first?.event?.id;
  expect.assert(id);
  const trigger = { action: "trigger", summary: "Checked the source." } as const;
  await expect(voice.run(trigger, "wrong-turn", "other")).rejects.toThrow();
  await expect(voice.run({ ...trigger, id }, "wrong-owner", "other")).rejects.toThrow();
  await expect(voice.run({ ...trigger, id: "wrong" }, "wrong-id", "turn")).rejects.toThrow();
  await voice.run({ ...request, reason: "Second" }, "two", "turn");
  await expect(voice.run(trigger, "ambiguous", "turn")).rejects.toThrow();
  expect(store.due()).toEqual([]);
});

it("holds a call scheduled on the Mac from phones only while the Mac can take it", () => {
  let sequence = 0;
  const mac = () => {
    const options = {
      action: "schedule",
      when: "milestone",
      reason: `Call ${++sequence}`,
    } as const;
    const { id } = store.command("a", options, "run", "mac") as { id: string };
    store.command("a", { action: "trigger", id, summary: "Ready" });
    return id;
  };
  const due = (device: string) => store.due(device).map(({ id }) => id);

  const absent = mac();
  expect(due("phone")).toEqual([absent]);
  store.noteMac();
  expect(due("phone")).toEqual([]);
  expect(store.claim(absent, "phone")).toBe(false);
  expect(store.claim(absent, "mac")).toBe(true);
  expect(store.claim(absent, "mac")).toBe(false);
  store.releaseMac();
  expect(due("phone")).toEqual([absent]);
  expect(store.claim(absent, "phone")).toBe(true);
  store.releaseMac();
  expect(store.claimed(absent, "phone")).toMatchObject({ id: absent });

  const ignored = mac();
  for (let second = 0; second < 15; second++) {
    store.noteMac();
    expect(due("phone")).toEqual([]);
    vi.advanceTimersByTime(1000);
  }
  store.noteMac();
  expect(due("phone")).toEqual([ignored]);
  store.command("a", { action: "cancel", id: ignored });
  expect(store.claim(ignored, "mac")).toBe(false);

  const elsewhere = schedule("milestone");
  store.command("a", { action: "trigger", id: elsewhere, summary: "From the phone" });
  expect(due("mac")).toEqual([]);
  expect(store.claim(elsewhere, "mac")).toBe(false);
  expect(due("phone")).toEqual([elsewhere]);

  const untaken = mac();
  store.claim(untaken, "mac");
  store.releaseMac();
  vi.advanceTimersByTime(10 * 60_000);
  expect(due("phone")).toEqual([]);
  expect(due("mac")).toEqual([]);
  expect(store.command("a", { action: "list" })).toMatchObject({
    callbacks: expect.arrayContaining([
      expect.objectContaining({ id: untaken, status: "expired" }),
    ]),
  });

  const answered = mac();
  store.claim(answered, "mac");
  store.report(answered, "mac", "answered");
  store.releaseMac();
  expect(store.claimed(answered, "mac")).toMatchObject({ id: answered });
});

it("restores question timers without ringing on an unchecked or already answered card", () => {
  const reopen = (name: string) => {
    const copy = NodePath.join(dir, name);
    NodeFS.mkdirSync(copy);
    NodeFS.copyFileSync(
      NodePath.join(dir, "callbacks.json"),
      NodePath.join(copy, "callbacks.json"),
    );
    return callbackStore(copy);
  };
  store.watchQuestion("a", "q");
  vi.setSystemTime(start + 40_000);
  const restarted = reopen("restarted");
  expect(restarted.questionTimers()).toEqual([{ threadId: "a", requestId: "q", delay: 20_000 }]);
  vi.setSystemTime(start + 61_000);
  expect(restarted.due()).toEqual([]);
  restarted.settleQuestion("a", "q", false);
  expect(restarted.due()).toEqual([]);
  store.settleQuestion("a", "q", true);
  expect(store.due()).toHaveLength(1);
  const offline = reopen("offline");
  expect(offline.due()).toEqual([]);
  expect(offline.questionTimers()[0]?.delay).toBe(0);
  offline.settleQuestion("a", "q", true);
  expect(offline.due()).toHaveLength(1);
  offline.voiceOpened("a")();
  expect(offline.due()).toEqual([]);
});

it("uses the open voice call or one phone call for several unanswered questions", () => {
  const close = store.voiceOpened("a");
  store.watchQuestion("a", "q");
  store.watchQuestion("a", "q");
  vi.setSystemTime(start + 60_000);
  store.settleQuestion("a", "q", true);
  expect(store.due()).toEqual([]);
  close();
  store.watchQuestion("a", "second");
  store.watchQuestion("a", "third");
  vi.setSystemTime(start + 120_000);
  store.settleQuestion("a", "second", true);
  store.settleQuestion("a", "third", true);
  expect(store.due()).toHaveLength(1);
  const phone = callbackDelivery(dir);
  const session = AuthSessionId.make("paired");
  const result = phone.handle(session, {
    action: "claim",
    id: store.due()[0]!.id,
    deviceId: "phone",
  });
  expect(result).toMatchObject({
    claimed: true,
    callback: { threadId: "a", reason: "T3 Code has a question", summary: "" },
  });
  expect(store.due()).toEqual([]);
});
