import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  createVoiceTranscript,
  fetchVoiceTranscript,
  voiceActivity,
  voiceMessages,
} from "./transcript.ts";

const ticket = async () => "wss://host.test/ws/voice?wsTicket=once";
const turn = { id: "voice:one", role: "user", text: "Hello" } as const;
const history = { type: "history", protocol: 2, items: [turn] };

class Socket {
  static opened: Socket[] = [];
  readonly url: URL;
  onmessage?: (event: { data: string }) => void;
  close = vi.fn();

  constructor(url: string) {
    this.url = new URL(url);
    Socket.opened.push(this);
  }

  receive(data: unknown) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }
}

it("keeps whitespace deltas between words and paragraphs without displaying trailing gaps", () => {
  const key = "env:spacing";
  const live = createVoiceTranscript(key);
  const reply = { id: "answer", role: "assistant" };
  const delta = (text: string) =>
    live.receive({ type: "turn.delta", turn_id: reply.id, delta: text });
  live.receive({ type: "turn.created", turn: { ...reply, transcript: "  First" } });
  delta(" ");
  expect(voiceMessages(key)[0]?.text).toBe("First");
  delta("sentence.");
  delta("\n");
  delta("\n");
  delta("Second.");
  delta("\n\n\n\n\n\n");
  const text = "First sentence.\n\nSecond.";
  expect(voiceMessages(key)[0]?.text).toBe(text);
  expect(live.finish()).toMatchObject([{ text, interrupted: true }]);
});

it("separates joined assistant sentences in streaming, final and restored turns", () => {
  const key = "env:joined";
  const live = createVoiceTranscript(key);
  const reply = { id: "joined", role: "assistant", transcript: "A sound should trigger." };
  const references = "See MyFile.ts, file.PDF, api.GetValue and https://mine.Example.org.";
  const raw = reply.transcript + "Got it.One detail is unconfirmed.I’ll check. " + references;
  const expected =
    reply.transcript + "\nGot it.\nOne detail is unconfirmed.\nI’ll check. " + references;
  live.receive({ type: "turn.created", turn: reply });
  live.receive({
    type: "turn.delta",
    turn_id: reply.id,
    delta: raw.slice(reply.transcript.length),
  });
  expect(voiceMessages(key)[0]?.text).toBe(expected);
  expect(live.receive({ type: "turn.done", turn: { ...reply, transcript: raw } })?.text).toBe(
    expected,
  );
  live.restore([
    { role: "assistant", text: raw },
    { role: "user", text: raw },
  ]);
  expect(voiceMessages(key).map((m) => m.text)).toEqual([expected, raw]);
});

describe("fetchVoiceTranscript", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Socket.opened = [];
    vi.stubGlobal("WebSocket", Socket);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("reads only the scoped thread through its ticket and restores saved metadata", async () => {
    const key = "env:thread:a & b";
    fetchVoiceTranscript(key, ticket);
    await vi.advanceTimersByTimeAsync(0);
    const [socket] = Socket.opened;
    expect(Object.fromEntries(socket!.url.searchParams)).toEqual({
      wsTicket: "once",
      mode: "voice-history",
      threadId: "thread:a & b",
    });
    const saved = {
      ...turn,
      text: "Hello\n\nThere",
      createdAt: "2026-03-01T00:00:00Z",
      interrupted: true,
    };
    socket!.receive({ ...history, items: [{ ...saved, text: "\nHello\n\nThere\n\n\n\n\n\n" }] });
    expect(voiceMessages(key)).toMatchObject([{ ...saved, streaming: false }]);
    expect(voiceMessages("other:thread:a & b")).toEqual([]);
    expect(socket!.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps a longer local transcript and ignores late history after a call starts", async () => {
    const key = "env:recent";
    const live = createVoiceTranscript(key);
    live.restore([turn, { role: "assistant", text: "Hi" }]);
    const recent = voiceMessages(key);
    fetchVoiceTranscript(key, ticket);
    await vi.advanceTimersByTimeAsync(0);
    Socket.opened[0]!.receive(history);
    expect(voiceMessages(key)).toBe(recent);

    const next = "env:incoming";
    fetchVoiceTranscript(next, ticket);
    await vi.advanceTimersByTimeAsync(0);
    const socket = Socket.opened[1]!;
    createVoiceTranscript(next);
    socket.receive(history);
    expect(voiceMessages(next)).toEqual([]);
    expect(socket.close).toHaveBeenCalledOnce();
  });

  it("restores saved work beside a longer local transcript and keeps it when a host sends none", async () => {
    const key = "env:work";
    createVoiceTranscript(key).restore([turn, { role: "assistant", text: "Hi" }]);
    const recent = voiceMessages(key);
    const work = {
      id: "job",
      kind: "request",
      text: "Check",
      groupId: "job",
      afterMessageId: turn.id,
    };
    for (const message of [{ ...history, activity: [work] }, history]) {
      fetchVoiceTranscript(key, ticket);
      await vi.advanceTimersByTimeAsync(0);
      Socket.opened.at(-1)!.receive(message);
      expect(voiceActivity(key)).toEqual([work]);
    }
    fetchVoiceTranscript(key, async () => {
      throw new Error("offline");
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(voiceActivity(key)).toEqual([work]);
    expect(voiceMessages(key)).toBe(recent);
  });

  it("replaces work another device saved mid-call with its later result", async () => {
    const key = "env:other-device";
    const tool = { id: "t", kind: "tool", text: "search", completedAt: "2026-01-01T00:00:00Z" };
    for (const status of ["interrupted", "completed"]) {
      fetchVoiceTranscript(key, ticket);
      await vi.advanceTimersByTimeAsync(0);
      Socket.opened.at(-1)!.receive({ ...history, activity: [{ ...tool, status }] });
      expect(voiceActivity(key)).toEqual([{ ...tool, status }]);
    }
  });

  it("preserves live updates made while loading, including turns that already finished", async () => {
    const key = "env:updated";
    const live = createVoiceTranscript(key);
    fetchVoiceTranscript(key, ticket);
    await vi.advanceTimersByTimeAsync(0);
    live.receive({ type: "turn.done", turn: { id: "two", role: "user", transcript: "Fresh" } });
    Socket.opened[0]!.receive(history);
    expect(voiceMessages(key)).toMatchObject([{ text: "Fresh" }]);
  });

  it("supersedes an earlier request and skips a thread with a streaming turn", async () => {
    const key = "env:reopen";
    fetchVoiceTranscript(key, ticket);
    await vi.advanceTimersByTimeAsync(0);
    fetchVoiceTranscript(key, ticket);
    await vi.advanceTimersByTimeAsync(0);
    const [first, second] = Socket.opened;
    expect(first!.close).toHaveBeenCalledOnce();
    first!.receive(history);
    second!.receive({ ...history, items: [{ ...turn, text: "Latest" }] });
    expect(voiceMessages(key)).toMatchObject([{ text: "Latest" }]);

    createVoiceTranscript(key).receive({
      type: "turn.created",
      turn: { id: "two", role: "assistant", transcript: "Speaking" },
    });
    const url = vi.fn(ticket);
    fetchVoiceTranscript(key, url);
    expect(url).not.toHaveBeenCalled();
  });

  it("bounds ticket and socket waits and ignores replies after timeout", async () => {
    const pending = Promise.withResolvers<string>();
    fetchVoiceTranscript("env:slow", () => pending.promise);
    fetchVoiceTranscript("env:silent", ticket);
    await vi.advanceTimersByTimeAsync(10_000);
    pending.resolve(await ticket());
    await vi.advanceTimersByTimeAsync(0);
    expect(Socket.opened).toHaveLength(1);
    const socket = Socket.opened[0]!;
    expect(socket.close).toHaveBeenCalledOnce();
    socket.receive(history);
    expect(voiceMessages("env:silent")).toEqual([]);
  });

  it("ignores invalid keys, unavailable hosts and incompatible or malformed history", async () => {
    const url = vi.fn(ticket);
    fetchVoiceTranscript("unscoped", url);
    expect(url).not.toHaveBeenCalled();
    fetchVoiceTranscript("env:offline", async () => {
      throw new Error("offline");
    });
    fetchVoiceTranscript("env:old", ticket);
    fetchVoiceTranscript("env:bad", ticket);
    await vi.advanceTimersByTimeAsync(0);
    Socket.opened[0]!.receive({ ...history, protocol: 1 });
    Socket.opened[1]!.receive({ ...history, items: [{ ...turn, text: 1 }] });
    expect(voiceMessages("env:old")).toEqual([]);
    expect(voiceMessages("env:bad")).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
