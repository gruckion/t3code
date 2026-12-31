import { afterEach, describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { createRealtimeSession, type VoiceEvents } from "./realtime.ts";
import { voiceMessages } from "./transcript.ts";

async function start(threadKey: string) {
  const sent: unknown[] = [];
  let socket!: Socket;
  class Socket {
    readyState = 1;
    onopen!: () => void;
    onmessage!: (event: { data: string }) => void;

    readonly url: string;

    constructor(url: string) {
      this.url = url;
      socket = this;
    }

    send(data: string) {
      if (this.readyState === 1) sent.push(JSON.parse(data));
    }

    close() {
      this.readyState = 3;
    }
  }
  vi.stubGlobal("WebSocket", Socket);
  const peer = { offer: "offer-sdp", answer: vi.fn(async () => {}), mute: vi.fn(), close: vi.fn() };
  const send = vi.fn();
  let events!: VoiceEvents;
  const session = createRealtimeSession({
    threadKey,
    connect: async (handlers) => {
      events = handlers;
      return peer;
    },
    url: async () => "wss://host.test/ws/voice",
    send,
  });
  onTestFinished(() => session.stop());
  await session.start({ running: false, replies: [] });
  socket.onopen();
  const receive = (message: unknown) => socket.onmessage({ data: JSON.stringify(message) });
  return { session, peer, events, socket, receive, sent, send };
}

afterEach(() => vi.unstubAllGlobals());

describe("createRealtimeSession", () => {
  it("keeps delegate requests, tool updates and responses separate from regular turns", async () => {
    const live = await start("env:chat");
    const request = {
      type: "delegation.created",
      item: {
        id: "item",
        content: [
          { type: "input_text", text: "Check progress" },
          { type: "private", text: "hidden" },
        ],
      },
    };
    live.events.data(JSON.stringify(request));
    expect(live.session.getSnapshot().investigating).toBe(true);
    const tool = {
      type: "delegate",
      kind: "tool",
      id: "lookup",
      text: "current_thread",
      arguments: "secret",
      status: "running",
    };
    live.receive(tool);
    expect(live.session.getSnapshot().delegateActivity?.at(-1)?.status).toBe("running");
    live.receive({ ...tool, status: "completed" });
    live.receive({ ...tool, kind: "reasoning", text: "private" });
    live.receive({ type: "delegate", kind: "response", id: "reply", text: "Done" });
    live.events.data(JSON.stringify({ type: "delegation.context.appended" }));
    expect(live.session.getSnapshot().investigating).toBe(false);
    expect(live.session.getSnapshot().delegateActivity).toEqual([
      { id: "item", kind: "request", text: "Check progress" },
      { id: "lookup", kind: "tool", text: "current_thread", status: "completed" },
      { id: "reply", kind: "response", text: "Done" },
    ]);
    expect(live.send).not.toHaveBeenCalled();
    expect(voiceMessages("env:chat")).toHaveLength(0);
  });
  it("confirms hang-up only after stopping the same session and flushing its last words", async () => {
    const live = await start("env:end");
    live.receive({ type: "history", protocol: 2, items: [] });
    live.events.connected();
    live.events.data(
      JSON.stringify({
        type: "turn.created",
        turn: { id: "last", role: "user", transcript: "Hang up" },
      }),
    );
    const observed: string[] = [];
    live.session.subscribe(() => observed.push(live.session.getSnapshot().state));
    live.peer.close.mockImplementation(() => {
      observed.push("peer");
    });
    const send = live.socket.send.bind(live.socket);
    live.socket.send = (data) => {
      observed.push(JSON.parse(data).type);
      send(data);
    };
    const command = { type: "tool", tool: "end_call", callId: "end-1" };
    live.receive(command);
    live.receive(command);
    expect(observed).toEqual(["turn", "peer", "off", "result"]);
    expect(live.sent.at(-1)).toMatchObject({
      type: "result",
      callId: "end-1",
      ok: true,
      ended: true,
    });
    expect(live.socket.readyState).toBe(3);
    expect(live.session.getSnapshot().error).toBeNull();
    expect(live.send).not.toHaveBeenCalled();
  });

  it("does not acknowledge successful hang-up if media teardown fails", async () => {
    const live = await start("env:failed-end");
    live.events.connected();
    live.peer.close.mockImplementation(() => {
      throw new Error("could not release");
    });
    live.receive({ type: "tool", tool: "end_call", callId: "bad" });
    expect(live.sent.at(-1)).toMatchObject({ callId: "bad", ok: false, ended: false });
    expect(live.socket.readyState).toBe(3);
    expect(live.session.getSnapshot().state).toBe("off");
  });

  it.each(["queue", "steer"] as const)(
    "sends an explicit %s request once during an active turn and reports the actual receipt",
    async (mode) => {
      const live = await start("env:" + mode);
      live.session.updateThread({ running: true, replies: [] });
      live.send.mockResolvedValue(mode === "queue" ? { queuedRunId: "queued-run" } : "steered");
      const cmd = {
        type: "tool",
        tool: "send_to_agent",
        mode,
        message: "Check the logs",
        messageId: "mid",
        callId: "id",
      };
      live.receive(cmd);
      live.receive(cmd);
      await Promise.resolve();
      expect(live.send).toHaveBeenCalledExactlyOnceWith("Check the logs", "mid", mode);
      expect(live.sent.at(-1)).toMatchObject({
        callId: "id",
        ok: true,
        delivery: mode === "queue" ? "queued" : "steered",
      });
      if (mode === "queue") expect(live.sent.at(-1)).toHaveProperty("queuedRunId", "queued-run");
      else expect(live.sent.at(-1)).not.toHaveProperty("queuedRunId");
    },
  );
  it("never falls back to auto for an unknown delivery mode", async () => {
    const live = await start("env:invalid");
    live.receive({
      type: "tool",
      tool: "send_to_agent",
      message: "Check the logs",
      mode: "other",
      callId: "invalid",
    });
    expect(live.send).not.toHaveBeenCalled();
    expect(live.sent.at(-1)).toMatchObject({ ok: false });
  });
  it.each([
    { type: "answer", sdp: "legacy" },
    { type: "history", items: [] },
    { type: "history", protocol: 1, items: [] },
  ])("rejects a legacy host for a scoped thread on %j", async (message) => {
    const live = await start("env:legacy");
    live.receive(message);
    expect(live.session.getSnapshot()).toMatchObject({
      state: "off",
      error: expect.stringContaining("Update T3 Code"),
    });
    expect(live.peer.answer).not.toHaveBeenCalled();
    expect(live.peer.close).toHaveBeenCalledOnce();
    expect(live.socket.readyState).toBe(3);
  });

  it("accepts an answer without history for an unscoped session", async () => {
    const live = await start("unscoped");
    expect(new URL(live.socket.url).searchParams.has("threadId")).toBe(false);
    live.receive({ type: "answer", sdp: "legacy" });
    expect(live.peer.answer).toHaveBeenCalledWith("legacy");
  });

  it("restores v2 history and saves only new speech without forwarding it to the coding agent", async () => {
    const key = "env:conversation";
    const live = await start(key);
    expect(new URL(live.socket.url).searchParams.get("threadId")).toBe("conversation");
    const prior = { id: "voice:old", role: "assistant", text: "Earlier.", interrupted: true };
    live.receive({ type: "history", protocol: 2, items: [prior] });
    live.receive({ type: "answer", sdp: "answer-sdp" });
    expect(live.peer.answer).toHaveBeenCalledWith("answer-sdp");
    expect(voiceMessages(key)).toMatchObject([{ ...prior, streaming: false }]);
    const speech = JSON.stringify({
      type: "turn.done",
      turn: { id: "new", role: "user", transcript: "Run the tests." },
    });
    live.events.data(speech);
    live.events.data(speech);
    live.session.stop();
    expect(live.sent).toEqual([
      { type: "offer", sdp: "offer-sdp" },
      expect.objectContaining({
        type: "turn",
        id: "voice:new",
        role: "user",
        text: "Run the tests.",
      }),
    ]);
    expect(live.send).not.toHaveBeenCalled();
  });

  it("saves an unfinished reply once before closing on deliberate stop", async () => {
    const key = "env:partial";
    const live = await start(key);
    live.receive({ type: "history", protocol: 2, items: [] });
    live.events.data(
      JSON.stringify({ type: "turn.created", turn: { id: "a", role: "assistant" } }),
    );
    live.events.data(JSON.stringify({ type: "turn.delta", turn_id: "a", delta: "I found" }));
    expect(live.sent).toHaveLength(1);
    live.session.stop();
    const partial = { id: "voice:a", role: "assistant", text: "I found", interrupted: true };
    expect(live.sent.slice(1)).toEqual([expect.objectContaining({ type: "turn", ...partial })]);
    expect(voiceMessages(key)).toMatchObject([{ ...partial, streaming: false }]);
    expect(live.socket.readyState).toBe(3);
    expect(live.session.getSnapshot()).toMatchObject({ state: "off", error: null });
    expect(live.send).not.toHaveBeenCalled();
  });

  it("reports audio metrics only while connected to a companion", async () => {
    const live = await start("env:metrics");
    live.events.audio?.({ jitterMs: 1 });
    live.receive({ type: "history", protocol: 2, items: [] });
    const metrics = { jitterMs: 15, packetsLost: 2 };
    live.events.audio?.(metrics);
    live.session.stop();
    live.events.audio?.({ jitterMs: 20 });
    expect(live.sent.slice(1)).toEqual([{ type: "audio", metrics }]);
  });
});
