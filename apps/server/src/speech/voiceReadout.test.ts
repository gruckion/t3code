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

it("does not queue a second read when overlapping speech shares only the opening words", () => {
  const reader = voiceReadout();
  const reply = { id: "a", text: "The page was opened in your browser." };
  reader.read([reply]);
  expect(reader.spoken("The page is ready.", false, "earlier")).toBeUndefined();
  expect(reader.current).toEqual(reply);
  expect(reader.spoken(reply.text, false, "readout")).toBeUndefined();
  expect(reader.current).toBeUndefined();
});

it.each([
  ["a spoken decimal", "It took 5.6 seconds.", ["It took five point six seconds."]],
  [
    "other spoken numbers",
    "On January 1, 2027, all 2,785 tests in #117 passed, 80% faster.",
    [
      "On January first, twenty twenty-seven, all two thousand seven hundred eighty-five tests in one seventeen passed, eighty percent faster.",
    ],
  ],
  ["a version", "Mac 7111.10 is ready.", ["Mac seven-one-one-one point ten is ready."]],
  ["a lead-in", "I’ll rerun the checks.", ["Got it.\nI’ll rerun the checks."]],
  [
    "a lead-in and a split turn",
    "I’ll trace why the test call repeated the update.",
    ["Yes, it works. I’ll trace why the test call repeated", "the update"],
  ],
])("moves on after the whole reply is heard with %s", (_, text, turns) => {
  const reader = voiceReadout();
  reader.read([{ id: "a", text }, second]);
  const results = turns.map((turn) => reader.spoken(turn));
  expect(results.slice(0, -1).every((result) => result === undefined)).toBe(true);
  expect(results.at(-1)).toEqual(second);
});

it.each([
  ["It took 5.6 seconds.", "It took five point seven seconds."],
  ["It took 5.6 seconds.", "It took five seconds."],
  ["The total is 20", "The total is twenty one."],
  ["The total is 5", "The total is 5.6."],
  ["All done.", "We’re not all done."],
  ["All done.", "Checking. All done except the iPhone."],
  ["I’ll rerun the checks.", "Got it. I’ll rerun the tests."],
])("does not count %j as heard after %j", (text, turn) => {
  const reader = voiceReadout();
  reader.read([{ id: "a", text }, second]);
  expect(reader.spoken(turn)).toBeUndefined();
  expect(reader.current).toEqual({ id: "a", text });
});

it("resumes at the whole number when speech stops inside it", () => {
  const reader = voiceReadout();
  reader.read([{ id: "a", text: "It took 5.6 seconds." }]);
  reader.spoken("It took five point", true);
  expect(reader.resume()).toEqual({ id: "a", text: "5.6 seconds." });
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
  const answers = vi.fn<Source["answers"]>().mockResolvedValue([]);
  const onAnswer = vi.fn();
  const reader = createVoiceReader(
    { snapshot, answers, lookup: vi.fn(), questions: async () => [] },
    undefined,
    speak,
    onAnswer,
  );
  onTestFinished(() => {
    reader.close();
    vi.useRealTimers();
  });
  return { reader, snap, snapshot, answers, onAnswer, speak };
}

it("keeps watching same-run commentary after a delayed user transcript precedes the full readout", async () => {
  const { reader, snap, speak } = liveReader();
  await reader.act("watch_each");
  snap.allReplies.push(first);
  await vi.advanceTimersToNextTimerAsync();
  expect(speak).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining(JSON.stringify(first.text)),
  );

  // The user started speaking before the read request, but WebRTC finalized their turn after it.
  reader.turn({ role: "user", text: "Once you have an update, let me know." });
  const transcript = { role: "assistant", id: "read-1", text: first.text + "\n\n" } as const;
  reader.turn(transcript);
  snap.lastUser = { id: "steer", text: "Prioritize the build.", replyIndex: 2 };
  snap.allReplies.push({ ...second, streaming: true });
  await vi.advanceTimersToNextTimerAsync();
  expect(speak).toHaveBeenCalledTimes(1);
  snap.allReplies[2] = second;
  await vi.advanceTimersToNextTimerAsync();
  expect(speak).toHaveBeenLastCalledWith(expect.stringContaining(JSON.stringify(second.text)));
  reader.turn(transcript);
  reader.turn({ role: "assistant", id: "read-2", text: second.text });
  await vi.advanceTimersByTimeAsync(5000);
  expect(speak).toHaveBeenCalledTimes(2);
  expect(JSON.parse(await reader.status())).toMatchObject({
    monitoring: { active: true, mode: "watch_each" },
    readout: "idle",
  });
});

it.each(["watch_each", "watch_next"])(
  "keeps commentary and ongoing coverage when %s is requested between polls",
  async (action) => {
    const { reader, snap, speak } = liveReader();
    await reader.act("watch_each");
    snap.allReplies.push(first);
    await reader.act(action);
    expect(JSON.parse(await reader.status()).monitoring.mode).toBe("watch_each");
    await vi.advanceTimersToNextTimerAsync();
    expect(speak).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(JSON.stringify(first.text)),
    );
  },
);

it("keeps a real interruption paused through unrelated speech and new commentary", async () => {
  const { reader, snap, speak } = liveReader();
  await reader.act("watch_each");
  snap.allReplies.push(first);
  await vi.advanceTimersToNextTimerAsync();
  reader.turn({ role: "user", text: "Stop." });
  reader.turn({ role: "assistant", text: "I'll check how", interrupted: true });
  reader.turn({ role: "assistant", text: "Understood." });
  snap.allReplies.push(second);
  await vi.advanceTimersByTimeAsync(5000);
  expect(speak).toHaveBeenCalledTimes(1);
  await reader.act("resume");
  await vi.advanceTimersToNextTimerAsync();
  expect(speak).toHaveBeenLastCalledWith(expect.stringContaining("XTOK delivers updates."));
  reader.turn({ role: "assistant", text: "XTOK delivers updates." });
  await vi.advanceTimersToNextTimerAsync();
  expect(speak).toHaveBeenLastCalledWith(expect.stringContaining(JSON.stringify(second.text)));
});

it("does not lose a streaming reply that finishes behind a newer completed message", () => {
  const reader = voiceReadout();
  const draft = { ...first, streaming: true };
  reader.watch([draft], "each");
  expect(reader.update([draft, second])).toEqual(second);
  reader.spoken(second.text);
  expect(reader.update([first, second])).toEqual(first);
  reader.spoken(first.text);
  expect(reader.update([first, second])).toBeUndefined();
});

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

it("reports a watch as active in status until its reply is handed to speech", async () => {
  const { reader, snap, speak } = liveReader();
  const status = async () => JSON.parse(await reader.status());
  expect(await status()).toMatchObject({ monitoring: { active: false }, readout: "idle" });
  const started = await reader.act("watch_next");
  expect(await status()).toMatchObject({
    monitoring: { active: true, mode: "watch_next", detail: started },
    readout: "idle",
  });
  snap.replies.push(plan);
  await vi.advanceTimersToNextTimerAsync();
  expect(speak).toHaveBeenCalledTimes(1);
  expect(await status()).toMatchObject({ monitoring: { active: false }, readout: "reading" });
  reader.turn({ role: "assistant", text: plan.text });
  expect(await status()).toMatchObject({ monitoring: { active: false }, readout: "idle" });
});

it("reports no watch after cancel, even when cancel lands during the status lookup", async () => {
  const { reader, snapshot, snap, speak } = liveReader();
  await reader.act("watch_next");
  const delayed = Promise.withResolvers<Snapshot>();
  snapshot.mockReturnValueOnce(delayed.promise);
  const pending = reader.status();
  expect(await reader.act("cancel")).toContain("Monitoring is not active.");
  delayed.resolve(snap);
  expect(JSON.parse(await pending).monitoring.active).toBe(false);
  expect(JSON.parse(await reader.status()).monitoring.active).toBe(false);
  snap.replies.push(plan);
  await vi.advanceTimersByTimeAsync(5000);
  expect(speak).not.toHaveBeenCalled();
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

it("keeps following a handoff after progress and reports each message's answer once", async () => {
  const { reader, snap, answers, onAnswer, speak } = liveReader();
  reader.follow("a");
  reader.follow("b");
  snap.allReplies.push({ ...first, afterMessageIds: ["a"] });
  await vi.advanceTimersToNextTimerAsync();
  expect(speak).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining(JSON.stringify(first.text)),
  );
  expect(onAnswer).not.toHaveBeenCalled();
  reader.turn({ role: "assistant", text: first.text });
  // Re-arming forgets what was read, but must not repeat the progress.
  await reader.act("watch_next");
  await vi.advanceTimersByTimeAsync(5000);
  expect(speak).toHaveBeenCalledTimes(1);

  const answer = { ...second, type: "answer" } as const;
  const shared = ["a", "b"].map((messageId) => ({ ...answer, messageId }));
  answers.mockResolvedValue(shared);
  await vi.advanceTimersToNextTimerAsync();
  reader.turn({ role: "assistant", text: second.text });
  await vi.advanceTimersByTimeAsync(5000);
  expect(speak).toHaveBeenCalledTimes(2);
  expect(speak).toHaveBeenLastCalledWith(expect.stringContaining(JSON.stringify(second.text)));
  expect(onAnswer.mock.calls).toEqual(shared.map((item) => [item]));
});

it("does not reread a reply that was progress and then became the answer", async () => {
  const { reader, snap, answers, onAnswer, speak } = liveReader();
  reader.follow("a");
  snap.allReplies.push({ ...first, afterMessageIds: ["a"] });
  await vi.advanceTimersToNextTimerAsync();
  reader.turn({ role: "assistant", text: first.text });
  await reader.act("watch_next");
  answers.mockResolvedValue([{ ...first, messageId: "a", type: "answer" }]);
  await vi.advanceTimersByTimeAsync(5000);
  expect(speak).toHaveBeenCalledTimes(1);
  expect(onAnswer).toHaveBeenCalledTimes(1);
});
