import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, onTestFinished, vi } from "vite-plus/test";
import { createVoiceReader } from "./voiceReader.ts";

type Source = Parameters<typeof createVoiceReader>[0];
type Snapshot = Awaited<ReturnType<Source["snapshot"]>>;

const first = { id: "one", text: "I’ll check how XTOK delivers updates." };
const second = { id: "two", text: "The correction was requested." };

function liveReader() {
  vi.useFakeTimers();
  const snap: Snapshot = {
    threadId: ThreadId.make("bound"),
    running: true,
    awaitingApproval: false,
    allReplies: [],
    replies: [],
  };
  const speak = vi.fn<(text: string) => void>();
  const answers = vi.fn<Source["answers"]>().mockResolvedValue([]);
  const onAnswer = vi.fn();
  const reader = createVoiceReader(
    { snapshot: async () => snap, answers, lookup: vi.fn(), questions: async () => [] },
    undefined,
    speak,
    onAnswer,
  );
  onTestFinished(() => {
    reader.close();
    vi.useRealTimers();
  });
  const settle = () => vi.advanceTimersByTimeAsync(5000);
  return { reader, snap, answers, onAnswer, speak, settle };
}
const reading = (text: string) => expect.stringContaining(JSON.stringify(text));

it("reads the reply to a new handoff after an interruption, and still resumes the old one", async () => {
  const { reader, snap, speak, settle } = liveReader();
  reader.follow("a");
  snap.allReplies.push({ ...first, afterMessageIds: ["a"] });
  await settle();
  reader.turn({ role: "user", text: "Stop. Ask it about the page." });
  reader.turn({ role: "assistant", text: "I'll check how", interrupted: true });
  reader.follow("b");
  await settle();
  expect(speak).toHaveBeenCalledTimes(1);
  expect(JSON.parse(await reader.status()).readout).toBe("paused");

  snap.allReplies.push({ ...second, afterMessageIds: ["b"] });
  await settle();
  expect(speak).toHaveBeenCalledTimes(2);
  expect(speak).toHaveBeenLastCalledWith(reading(second.text));
  reader.turn({ role: "assistant", text: second.text });
  await settle();
  expect(speak).toHaveBeenCalledTimes(2);
  await reader.act("resume");
  await settle();
  expect(speak).toHaveBeenCalledTimes(3);
  expect(speak).toHaveBeenLastCalledWith(reading("XTOK delivers updates."));
});

it("stays paused when the user interrupts without a new handoff", async () => {
  const { reader, snap, speak, settle } = liveReader();
  reader.follow("a");
  reader.follow("b");
  snap.allReplies.push({ ...first, afterMessageIds: ["a"] });
  await settle();
  reader.turn({ role: "user", text: "Stop." });
  // A repeated receipt is not a new request.
  reader.follow("b");
  snap.allReplies.push({ ...second, afterMessageIds: ["b"] });
  await settle();
  expect(speak).toHaveBeenCalledTimes(1);
});

it("resumes all of a long reply that a new handoff set aside", async () => {
  const { reader, snap, speak, settle } = liveReader();
  const text = "A long sentence to read. ".repeat(100);
  reader.follow("a");
  snap.allReplies.push({ id: "long", text, afterMessageIds: ["a"] });
  await settle();
  reader.turn({ role: "user", text: "Ask it something else." });
  reader.follow("b");
  await reader.act("resume");
  let read = "";
  for (let call = 1; read.length < text.length; call++) {
    await settle();
    const sent = speak.mock.calls[call]?.[0];
    if (!sent) break;
    const chunk: string = JSON.parse(sent.slice(sent.indexOf('"')));
    read += chunk;
    reader.turn({ role: "assistant", text: chunk });
  }
  expect(read).toBe(text);
});

// 1 January 2027: the host read a reply over, and then after, the assistant's own account of it.
it("waits for the assistant to finish, then reads only what it has not already said", async () => {
  const { reader, snap, answers, onAnswer, speak, settle } = liveReader();
  const rest = "The failure report reached this thread too.";
  const text =
    "Dia was already signed in. I switched from the company team to your personal team and confirmed the membership is active. " +
    rest;
  reader.follow("a");
  reader.activity(true);
  snap.allReplies.push({ id: "dia", text, afterMessageIds: ["a"] });
  await reader.status();
  reader.activity(false);
  const paraphrase =
    "Dia was signed in, but on the company team. The main thread switched it to your personal team and confirmed your membership is active.";
  reader.speaking("assistant", paraphrase);
  await vi.advanceTimersByTimeAsync(9000);
  expect(speak).not.toHaveBeenCalled();
  reader.turn({ role: "assistant", text: paraphrase });
  await settle();
  expect(speak).toHaveBeenCalledExactlyOnceWith(reading(rest));
  reader.turn({ role: "assistant", text: rest });

  const answer = { id: "done", text: "The build passed.", messageId: "a", type: "answer" } as const;
  snap.allReplies.push(answer);
  await reader.status();
  reader.turn({ role: "assistant", text: "Yes, the build passed." });
  answers.mockResolvedValue([answer]);
  await settle();
  expect(speak).toHaveBeenCalledTimes(1);
  expect(onAnswer).toHaveBeenCalledExactlyOnceWith(answer);
});

it.each([
  ["a lost negation", "The tests have not passed on Mac.", "The tests have passed on Mac.", false],
  ["a changed number", "All 12 tests passed on the Mac.", "All 11 tests passed on the Mac.", false],
  ["an interruption", "The tests passed on the Mac.", "The tests passed on the Mac.", true],
])("still reads the original after %s", async (_, text, said, interrupted) => {
  const { reader, snap, speak, settle } = liveReader();
  reader.follow("a");
  snap.allReplies.push({ id: "tests", text, afterMessageIds: ["a"] });
  await reader.status();
  reader.turn({ role: "assistant", text: said, interrupted });
  await settle();
  expect(speak).toHaveBeenCalledExactlyOnceWith(reading(text));
});

it("still reads a reply if the end of the assistant's turn never arrives", async () => {
  const { reader, snap, speak } = liveReader();
  reader.follow("a");
  snap.allReplies.push({ ...first, afterMessageIds: ["a"] });
  reader.speaking("assistant", "I will check that for you now.");
  await vi.advanceTimersByTimeAsync(10_000);
  expect(speak).toHaveBeenCalledExactlyOnceWith(reading(first.text));
});

const unconfirmedIn = async (reader: ReturnType<typeof liveReader>["reader"]) =>
  JSON.parse(await reader.status()).unconfirmedReadouts;

it("moves on once after a paraphrase, and repeats the original only when asked", async () => {
  const { reader, snap, speak, settle } = liveReader();
  await reader.act("watch_each");
  snap.allReplies.push(first);
  await settle();
  reader.turn({ role: "assistant", id: "a", text: "Updates to XTOK are being looked at." });
  // Hearing other words does not prove the original was heard.
  reader.playback("a", true);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(speak).toHaveBeenCalledTimes(1);
  expect(await unconfirmedIn(reader)).toEqual([{ text: first.text, spokenInFull: false }]);

  snap.allReplies.push(second);
  await settle();
  expect(speak).toHaveBeenLastCalledWith(reading(second.text));
  reader.turn({ role: "assistant", id: "b", text: second.text });
  reader.playback("b", true);
  await reader.act("replay");
  await settle();
  expect(speak).toHaveBeenCalledTimes(3);
  expect(speak).toHaveBeenLastCalledWith(reading(first.text));
  reader.turn({ role: "assistant", id: "c", text: first.text });
  reader.playback("c", true);
  expect(await unconfirmedIn(reader)).toBeUndefined();
  await expect(reader.act("replay")).rejects.toThrow();
});

it("moves on when a readout is met with silence", async () => {
  const { reader, snap, speak } = liveReader();
  snap.lastUser = { id: "u", text: "Go", replyIndex: 0 };
  snap.allReplies.push(first, second);
  await reader.act("each");
  await vi.advanceTimersByTimeAsync(30_000);
  expect(speak.mock.calls).toEqual([[reading(first.text)], [reading(second.text)]]);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(speak).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});

it.each([undefined, false])(
  "keeps a full readout replayable when its playback receipt is %s",
  async (played) => {
    const { reader, snap, speak, settle } = liveReader();
    reader.follow("a");
    snap.allReplies.push({ ...first, afterMessageIds: ["a"] });
    await settle();
    reader.turn({ role: "assistant", id: "a", text: first.text });
    if (played !== undefined) reader.playback("a", played);
    reader.playback("other", true);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(await unconfirmedIn(reader)).toEqual([{ text: first.text, spokenInFull: true }]);
  },
);

it("does not read on when the user cuts off the end of a long reply", async () => {
  const { reader, snap, speak, settle } = liveReader();
  const text = "A long sentence to read. ".repeat(100);
  reader.follow("a");
  snap.allReplies.push({ id: "long", text, afterMessageIds: ["a"] });
  await settle();
  const sent = speak.mock.calls[0]?.[0] ?? "";
  const chunk: string = JSON.parse(sent.slice(sent.indexOf('"')));
  reader.turn({ role: "assistant", id: "a", text: chunk });
  reader.playback("a", false);
  await settle();
  expect(speak).toHaveBeenCalledTimes(1);
  await reader.act("resume");
  await settle();
  expect(speak).toHaveBeenCalledTimes(2);
});

it.each([
  ["talks over one reply", "What does that mean?", 2],
  ["asks for quiet", "Hang on a second.", 1],
])("reads the next handoff reply only as asked when the user %s", async (_, said, calls) => {
  const { reader, snap, speak, settle } = liveReader();
  reader.follow("a");
  reader.follow("b");
  snap.allReplies.push({ ...first, afterMessageIds: ["a"] });
  await settle();
  reader.turn({ role: "user", text: said });
  reader.turn({ role: "assistant", text: "I'll check how", interrupted: true });
  await settle();
  expect(speak).toHaveBeenCalledTimes(1);
  snap.allReplies.push({ ...second, afterMessageIds: ["b"] });
  await settle();
  expect(speak).toHaveBeenCalledTimes(calls);
});

it("does not mute later replies when the user speaks after a paraphrase has ended", async () => {
  const { reader, snap, speak, settle } = liveReader();
  await reader.act("watch_each");
  snap.allReplies.push(first);
  await settle();
  reader.turn({ role: "assistant", text: "Updates are being looked at." });
  reader.turn({ role: "user", text: "Okay, thanks." });
  snap.allReplies.push(second);
  await settle();
  expect(speak).toHaveBeenCalledTimes(2);
  expect(speak).toHaveBeenLastCalledWith(reading(second.text));
});

it("starts at a named section and continues through later complete replies", async () => {
  const { reader, snap, settle, speak } = liveReader();
  snap.allReplies.push(
    { id: "plan", text: "Earlier context.\n\n## Next steps\nCheck audio." },
    second,
  );
  await reader.act("from", "next steps");
  await settle();
  expect(speak).toHaveBeenCalledWith(expect.stringContaining("Check audio."));
  expect(speak).not.toHaveBeenCalledWith(expect.stringContaining("Earlier context."));
  reader.turn({ role: "assistant", text: "Next steps. Check audio." });
  await settle();
  expect(speak).toHaveBeenLastCalledWith(reading(second.text));
});

it("asks for a clearer starting point instead of guessing or defaulting to the newest reply", async () => {
  const { reader, snap, speak, settle } = liveReader();
  snap.allReplies.push({ id: "a", text: "## Notes\nOne" }, { id: "b", text: "## Notes\nTwo" });
  await expect(reader.act("from", "notes")).rejects.toThrow(/unique/);
  await expect(reader.act("from", "missing")).rejects.toThrow(/unique/);
  await settle();
  expect(speak).not.toHaveBeenCalled();
});

it("reads a finished handoff at a pause even while another private lookup is running", async () => {
  const { reader, answers, speak, settle } = liveReader();
  reader.follow("report");
  reader.activity(true);
  answers.mockResolvedValue([{ ...second, type: "answer", messageId: "report" }]);
  reader.speaking("assistant", "I'll check the repository while you wait.");
  await vi.advanceTimersByTimeAsync(1500);
  expect(speak).not.toHaveBeenCalled();
  reader.turn({ role: "assistant", text: "I'll check the repository while you wait." });
  await settle();
  expect(speak).toHaveBeenCalledExactlyOnceWith(reading(second.text));
});
