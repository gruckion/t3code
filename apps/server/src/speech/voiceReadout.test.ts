import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, onTestFinished, vi } from "vite-plus/test";
import { createVoiceReader } from "./voiceReader.ts";
import { voiceReadout } from "./voiceReadout.ts";

const first = { id: "1", text: "I’ll check how XTOK delivers updates." };
const second = { id: "2", text: "The correction was requested. I haven’t confirmed it." };
const plan = {
  id: "3",
  text: "## Proposed approach\n\n1. Preserve upstream.\n2. Sign Mine.\n\nDo you approve?",
};

it("reads the ordered original messages, never advancing on a paraphrase or guessed adoption", () => {
  const reader = voiceReadout();
  expect(reader.read([first, first, second, plan])).toEqual(first);
  expect(reader.spoken("The OTA change was adopted.")).toBeUndefined();
  expect(reader.current).toEqual(first);
  expect(reader.spoken("I'll check how XTOK delivers updates!", false, "a")).toEqual(second);
  expect(reader.spoken(second.text, false, "a")).toBeUndefined();
  expect(reader.current).toEqual(second);
  expect(reader.spoken(second.text)).toEqual(plan);
  expect(reader.spoken(plan.text)).toBeUndefined();
  expect(reader.current).toBeUndefined();
});

it("notifies once for a requested plan, even when a streaming item becomes an approval wait while busy", () => {
  const reader = voiceReadout();
  const draft = { ...plan, text: "Working", streaming: true };
  reader.watch([first, draft], "next");
  expect(reader.update([second, first, draft])).toBeUndefined();
  expect(reader.update([first, plan], false)).toBeUndefined();
  expect(reader.isWatching).toBe(true);
  expect(reader.update([first, plan])).toEqual(plan);
  expect(reader.isWatching).toBe(false);
  expect(reader.update([first, plan])).toBeUndefined();
  expect(reader.spoken(plan.text)).toBeUndefined();
  expect(reader.update([first, plan, second])).toBeUndefined();
});

it("holds new replies during an interruption and resumes from the first unmatched word", () => {
  const reader = voiceReadout();
  reader.watch([], "each");
  expect(reader.update([first])).toEqual(first);
  expect(reader.spoken("I'll check how", true)).toBeUndefined();
  expect(reader.paused).toBe(true);
  expect(reader.update([first, second, second])).toBeUndefined();
  expect(reader.spoken("Ignore the rest.")).toBeUndefined();
  expect(reader.resume()).toEqual({ id: first.id, text: "XTOK delivers updates." });
  expect(reader.spoken("XTOK delivers updates.")).toEqual(second);
  reader.interrupt();
  expect(reader.resume()).toEqual(second);
  expect(reader.spoken(second.text, true)).toBeUndefined();
  expect(reader.update([second, plan])).toBeUndefined();
  expect(reader.resume()).toEqual(plan);
  reader.cancel();
  expect(reader.update([plan, first])).toBeUndefined();
  expect(reader.resume()).toBeUndefined();
});

it("does not skip words or the next message when an acknowledgement was interrupted", () => {
  const reader = voiceReadout();
  expect(reader.read([first, second])).toEqual(first);
  reader.spoken("Sure, I'll read it now.", true);
  expect(reader.resume()).toEqual(first);
  reader.interrupt("I’ll check if the feature works");
  expect(reader.resume()).toEqual({ id: first.id, text: "how XTOK delivers updates." });
});

it("passes the entire long reply through in bounded original chunks", () => {
  const reader = voiceReadout();
  const text = "One sentence here. Another sentence here.\n".repeat(320) + "Approve the plan?";
  let chunk = reader.read([{ id: "long", text }]);
  let spoken = "";
  while (chunk && spoken.length < text.length) {
    expect(chunk.text.length).toBeLessThanOrEqual(1200);
    spoken += chunk.text;
    chunk = reader.spoken(chunk.text);
  }
  expect(spoken).toBe(text);
  expect(chunk).toBeUndefined();
});

type Source = Parameters<typeof createVoiceReader>[0];
type Snapshot = Awaited<ReturnType<Source["snapshot"]>>;

function liveReader() {
  vi.useFakeTimers();
  const snap: Snapshot = {
    threadId: ThreadId.make("bound"),
    running: true,
    awaitingApproval: false,
    lastUser: { id: "mine", text: "Read the plan", replyIndex: 1 },
    allReplies: [{ id: "older", text: "An unrelated earlier answer." }],
    replies: [],
  };
  const snapshot = vi.fn<Source["snapshot"]>().mockResolvedValue(snap);
  const speak = vi.fn<(text: string) => void>();
  const reader = createVoiceReader({ snapshot, lookup: vi.fn() }, undefined, speak);
  onTestFinished(() => {
    reader.close();
    vi.useRealTimers();
  });
  return { reader, snap, snapshot, speak };
}

it("waits through a busy turn and reads a completed approval plan once without competing with speech", async () => {
  const { reader, snap, speak } = liveReader();
  await reader.act("watch_next");
  reader.activity(true);
  snap.allReplies.push(first);
  snap.replies.push({ ...plan, streaming: true });
  await vi.advanceTimersToNextTimerAsync();
  snap.replies = [plan];
  snap.awaitingApproval = true;
  await vi.advanceTimersToNextTimerAsync();
  expect(speak).not.toHaveBeenCalled();
  reader.activity(false);
  await vi.advanceTimersToNextTimerAsync();
  expect(speak).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(JSON.stringify(plan.text)));
  reader.turn({ role: "assistant", text: plan.text });
  snap.replies.push(second);
  await vi.advanceTimersByTimeAsync(10000);
  expect(speak).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

it("announces a pending approval only once without needing a new answer", async () => {
  const { reader, snap, speak } = liveReader();
  await reader.act("watch_each");
  reader.activity(true);
  snap.awaitingApproval = true;
  await vi.advanceTimersToNextTimerAsync();
  expect(speak).not.toHaveBeenCalled();
  reader.activity(false);
  await vi.advanceTimersToNextTimerAsync();
  await vi.advanceTimersToNextTimerAsync();
  expect(speak).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("review"));
  await reader.act("cancel");
  expect(vi.getTimerCount()).toBe(0);
});

it("recovers from a transient lookup failure and stops with one warning after repeated failures", async () => {
  const { reader, snapshot, snap, speak } = liveReader();
  await reader.act("watch_each");
  snapshot.mockRejectedValueOnce(new Error("temporary"));
  await vi.advanceTimersToNextTimerAsync();
  expect(speak).not.toHaveBeenCalled();
  snap.allReplies.push(first);
  await vi.advanceTimersToNextTimerAsync();
  expect(speak).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining(JSON.stringify(first.text)),
  );
  reader.turn({ role: "assistant", text: first.text });
  snapshot.mockRejectedValue(new Error("disconnected"));
  await vi.advanceTimersToNextTimerAsync();
  await vi.advanceTimersToNextTimerAsync();
  expect(speak).toHaveBeenCalledTimes(1);
  await vi.advanceTimersToNextTimerAsync();
  expect(speak).toHaveBeenLastCalledWith(expect.stringContaining("unavailable"));
  expect(vi.getTimerCount()).toBe(0);
});

it("reads each original since the last user in order and resumes the interrupted message from that snapshot", async () => {
  const { reader, snapshot, snap, speak } = liveReader();
  snap.allReplies.push(first, second, plan);
  await reader.act("each");
  await vi.advanceTimersToNextTimerAsync();
  reader.turn({ role: "assistant", text: first.text });
  await vi.advanceTimersToNextTimerAsync();
  reader.turn({ role: "assistant", text: "The correction was requested.", interrupted: true });
  reader.turn({ role: "user", text: "Just a second" });
  await vi.advanceTimersByTimeAsync(5000);
  expect(speak).toHaveBeenCalledTimes(2);
  snap.allReplies = [{ id: "other", text: "Wrong conversation." }];
  await reader.act("resume");
  await vi.advanceTimersToNextTimerAsync();
  reader.turn({ role: "assistant", text: "I haven’t confirmed it." });
  await vi.advanceTimersToNextTimerAsync();
  expect(snapshot).toHaveBeenCalledTimes(1);
  expect(speak.mock.calls).toEqual(
    [first.text, second.text, "I haven’t confirmed it.", plan.text].map((text) => [
      expect.stringContaining(JSON.stringify(text)),
    ]),
  );
});

it("does not read unrelated messages when the requested user or bound thread is missing", async () => {
  const { reader, snapshot, snap, speak } = liveReader();
  delete snap.lastUser;
  await expect(reader.act("each")).rejects.toThrow();
  snapshot.mockRejectedValueOnce(new Error("Voice thread unavailable."));
  await expect(reader.act("watch_next")).rejects.toThrow("Voice thread unavailable.");
  await expect(reader.act("resume")).rejects.toThrow();
  expect(speak).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("discards in-flight lookups on teardown and cancels pending readouts when speech fails", async () => {
  const { reader, snapshot, snap, speak } = liveReader();
  snap.replies.push(first);
  await reader.act("latest");
  reader.failed();
  expect(vi.getTimerCount()).toBe(0);
  await reader.act("watch_next");
  const delayed = Promise.withResolvers<Snapshot>();
  snapshot.mockReturnValueOnce(delayed.promise);
  await vi.advanceTimersToNextTimerAsync();
  reader.close();
  delayed.resolve({ ...snap, replies: [plan] });
  await vi.advanceTimersByTimeAsync(5000);
  expect(speak).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("returns the full original plan to the speaking layer, keeping later commentary separate", async () => {
  const { reader, snap, speak } = liveReader();
  const answer = { ...plan, text: "First step. ".repeat(800) + plan.text };
  const draft = { id: "draft", text: "An unfinished answer", streaming: true };
  snap.allReplies.push(answer, second, draft);
  snap.replies.push(answer, draft);
  expect(JSON.parse(await reader.status())).toMatchObject({
    threadId: "bound",
    lastVoiceHandoff: null,
    lastUser: snap.lastUser,
    latestAnswer: answer.text,
    latestReply: second.text,
  });
  expect(speak).not.toHaveBeenCalled();
});

it("uses the late interrupted transcript if the user's interruption arrived first", async () => {
  const { reader, snap, speak } = liveReader();
  snap.allReplies.push(second);
  await reader.act("each");
  await vi.advanceTimersToNextTimerAsync();
  reader.turn({ role: "user", text: "Pause." });
  reader.turn({
    role: "assistant",
    interrupted: true,
    text: "The correction was requested.",
    id: "a",
  });
  await reader.act("resume");
  await vi.advanceTimersToNextTimerAsync();
  expect(speak).toHaveBeenLastCalledWith(
    expect.stringContaining(JSON.stringify("I haven’t confirmed it.")),
  );
});

it("never substitutes an older answer for a pending plan", async () => {
  const { reader, snap, speak } = liveReader();
  snap.replies.push(snap.allReplies[0]!);
  await expect(reader.act("latest")).rejects.toThrow();
  expect(speak).not.toHaveBeenCalled();
});

it("reads the original after a failed investigation without another prompt or duplicate", async () => {
  const { reader, snap, speak } = liveReader();
  snap.allReplies.push(plan);
  snap.replies.push(plan);
  reader.turn({ role: "user", text: "Please read me the latest plan." });
  reader.activity(true);
  reader.activity(false, true);
  reader.activity(false, true);
  await vi.advanceTimersByTimeAsync(5000);
  expect(speak).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(JSON.stringify(plan.text)));
  reader.turn({ role: "user", text: "Don't read the plan." });
  reader.activity(false, true);
  await vi.advanceTimersByTimeAsync(5000);
  expect(speak).toHaveBeenCalledTimes(1);
});
