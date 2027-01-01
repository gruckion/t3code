import { mSource } from "gt-i18n";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { createRealtimeSession, type VoiceEvents } from "./realtime.ts";
import { buildVoiceTimeline } from "./timeline.ts";
import { voiceActivity, voiceMessages } from "./transcript.ts";

async function start(
  threadKey: string,
  options: Pick<
    Parameters<typeof createRealtimeSession>[0],
    | "callback"
    | "onCallbackRequest"
    | "onCallbackScheduled"
    | "callbackContext"
    | "voiceCallbacks"
    | "transferFrom"
  > = {},
) {
  const sent: unknown[] = [];
  let socket!: Socket;
  class Socket {
    readyState = 1;
    onopen!: () => void;
    onmessage!: (event: { data: string }) => void;
    onclose!: (event: { code: number }) => void;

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
  const peer = {
    offer: "offer-sdp",
    answer: vi.fn(async () => {}),
    mute: vi.fn(),
    silenceOutput: vi.fn(),
    prepareReadyCue: vi.fn(),
    playReadyCue: vi.fn(),
    playThinkingCue: vi.fn(),
    stopThinkingCue: vi.fn(),
    close: vi.fn<(hangUpCue?: Uint8Array<ArrayBuffer>) => void>(),
  };
  const send = vi.fn();
  let events!: VoiceEvents;
  const onListening = vi.fn();
  const session = createRealtimeSession({
    ...options,
    onListening,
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
  return { session, onListening, peer, events, socket, receive, sent, send };
}

afterEach(() => vi.unstubAllGlobals());

describe("createRealtimeSession", () => {
  it("silences the ETA reply from the earliest input words and stays quiet through reassurance", async () => {
    const live = await start("env:eta");
    const data = (event: object) => live.events.data(JSON.stringify(event));
    const say = (id: string, transcript: string) =>
      data({ type: "turn.done", turn: { id, role: "user", transcript } });
    live.events.connected();
    data({ type: "session.started" });
    say("narration", "We don't need to tell me what you're doing, by the way. So");
    data({ type: "input_transcript.added", item: { text: " send, shut" } });
    data({ type: "input_transcript.added", item: { text: " up" } });
    expect(live.peer.silenceOutput.mock.calls).toEqual([[true]]);
    say("command", "send, shut up Shut up Shut up");
    data({
      type: "turn.done",
      turn: { id: "reassurance", role: "assistant", transcript: "Okay, it won't happen again" },
    });
    say("again", "Stop.");
    data({ type: "output_transcript.added" });
    expect(live.session.getSnapshot().state).toBe("listening");
    expect(live.peer.silenceOutput.mock.calls).toEqual([[true]]);
    say("new", "When will the phone be ready?");
    expect(live.peer.silenceOutput.mock.calls).toEqual([[true], [false]]);
  });

  it("cuts incoming audio on a partial stop, ignores repeated stops and fillers, and lets a new question through", async () => {
    const live = await start("env:stop");
    const data = (event: object) => live.events.data(JSON.stringify(event));
    const say = (id: string, transcript: string) =>
      data({ type: "turn.done", turn: { id, role: "user", transcript } });
    live.events.connected();
    data({ type: "session.started" });
    data({ type: "turn.created", turn: { id: "stop", role: "user" } });
    data({ type: "turn.delta", turn_id: "stop", delta: "Stop" });
    expect(live.peer.silenceOutput).toHaveBeenCalledWith(true);
    say("stop", "Stop, stop");
    data({ type: "output_transcript.added" });
    data({
      type: "turn.done",
      turn: {
        id: "late",
        role: "assistant",
        transcript: "Mm-hm. What should trigger the callback?",
      },
    });
    say("again", "Shut up. Stop speaking.");
    say("pause", "Um");
    say("sniff", "[sniff]");
    say("gasp", "[gasp");
    say("inhale", "[inhale]");
    expect(live.session.getSnapshot().state).toBe("listening");
    expect(live.peer.silenceOutput.mock.calls).toEqual([[true]]);
    expect(live.peer.close).not.toHaveBeenCalled();
    say("next", "How many agents can run?");
    expect(live.peer.silenceOutput.mock.calls).toEqual([[true], [false]]);
    say("notSpeech", "Stop the build");
    expect(live.peer.silenceOutput).toHaveBeenCalledTimes(2);
  });

  it("keeps the caller’s whole request and never shows or saves muted replies after stop", async () => {
    const key = "env:stop-mid-request";
    const live = await start(key);
    live.events.connected();
    live.events.data('{"type":"session.started"}');
    live.receive({ type: "history", protocol: 2, items: [] });
    const data = (event: object) => live.events.data(JSON.stringify(event));
    const user = {
      id: "request",
      role: "user",
      transcript: "Stop talking. Can you use as many sub-agents as needed?",
    };
    data({
      type: "turn.created",
      turn: { id: "first", role: "assistant", transcript: "Go ahead—" },
    });
    data({ type: "turn.created", turn: { id: user.id, role: user.role } });
    data({ type: "input_transcript.added", item: { text: "Stop talking." } });
    expect(live.peer.silenceOutput).toHaveBeenCalledWith(true);
    const partial = { role: "assistant", text: "Go ahead—", interrupted: true };
    expect(voiceMessages(key)[0]).toMatchObject({ ...partial, streaming: false });
    data({ type: "turn.delta", turn_id: "first", delta: " more" });
    data({
      type: "turn.done",
      turn: { id: "first", role: "assistant", transcript: "Go ahead— more" },
    });
    data({ type: "turn.done", turn: user });
    data({
      type: "turn.done",
      turn: { id: "echo", role: "assistant", transcript: "as many sub-agents" },
    });
    const muted = { id: "muted", role: "assistant" };
    data({ type: "turn.created", turn: muted });
    data({ type: "turn.delta", turn_id: muted.id, delta: "I'll pass it along.\n\n\n\n Got it." });
    const request = { role: "user", text: user.transcript };
    expect(voiceMessages(key)).toMatchObject([partial, request]);
    expect(live.peer.silenceOutput.mock.calls).toEqual([[true]]);
    data({ type: "output_audio_buffer.started" });
    const next = { id: "next", role: "user", transcript: "Can you still hear me?" };
    data({ type: "turn.done", turn: next });
    expect(live.peer.silenceOutput.mock.calls).toEqual([[true]]);
    data({ type: "output_audio_buffer.cleared" });
    expect(live.peer.silenceOutput.mock.calls).toEqual([[true], [false]]);
    data({ type: "turn.done", turn: { ...muted, transcript: "Got it." } });
    data({
      type: "turn.done",
      turn: { id: "answer", role: "assistant", transcript: "Yes.\n\nI can.\n\n\n\n\n\n" },
    });
    live.session.stop();
    const expected = [
      partial,
      request,
      { role: "user", text: next.transcript },
      { role: "assistant", text: "Yes.\n\nI can." },
    ];
    expect(voiceMessages(key)).toMatchObject(expected);
    expect(live.sent.slice(1)).toMatchObject(expected);
  });

  it("keeps the streamed words once when a barge-in clears output before a late final", async () => {
    const key = "env:cleared";
    const live = await start(key);
    live.events.connected();
    live.events.data('{"type":"session.started"}');
    live.receive({ type: "history", protocol: 2, items: [] });
    const data = (event: object) => live.events.data(JSON.stringify(event));
    const empty = { id: "empty", role: "assistant" };
    data({ type: "turn.created", turn: empty });
    data({ type: "turn.done", turn: { ...empty, status: "cancelled", transcript: "\n\n" } });
    const turn = { id: "reply", role: "assistant", transcript: "First words " };
    data({ type: "turn.created", turn });
    data({ type: "output_audio_buffer.started" });
    data({ type: "output_audio_buffer.cleared" });
    data({ type: "turn.done", turn: { ...turn, transcript: "First words and the rest" } });
    const user = { id: "user", role: "user", transcript: "Wait" };
    data({ type: "turn.created", turn: user });
    data({ type: "turn.done", turn: { ...user, transcript: "", status: "interrupted" } });
    live.session.stop();
    const expected = [
      { role: "assistant", text: "First words", interrupted: true },
      { role: "user", text: "Wait", interrupted: true },
    ];
    expect(voiceMessages(key)).toMatchObject(expected);
    expect(live.sent.slice(1)).toMatchObject(expected);
  });

  it("nudges the mic only on muted speech and clears the nudge on unmute", async () => {
    const live = await start("env:muted-speech");
    live.events.connected();
    live.events.data(JSON.stringify({ type: "session.started" }));
    const nudge = () => live.session.getSnapshot().mutedSpeechAt;
    live.events.onMutedSpeech?.();
    expect(nudge()).toBeUndefined();
    live.session.setMuted(true);
    expect(nudge()).toBeUndefined();
    live.events.onMutedSpeech?.();
    const first = nudge();
    expect(first).toBeTypeOf("number");
    live.events.onMutedSpeech?.();
    expect(nudge()).toBe(first);
    live.session.setMuted(false);
    expect(nudge()).toBeUndefined();
  });

  it.each([true, false])(
    "signals listening once after both startup signals (transport first %s)",
    async (transportFirst) => {
      const live = await start("env:ready");
      const started = () => live.events.data(JSON.stringify({ type: "session.started" }));
      const connected = () => live.events.connected();
      (transportFirst ? connected : started)();
      expect(live.onListening).not.toHaveBeenCalled();
      expect(live.peer.playReadyCue).not.toHaveBeenCalled();
      expect(live.session.getSnapshot().state).toBe("preparing");
      (transportFirst ? started : connected)();
      expect(live.session.getSnapshot().state).toBe("listening");
      started();
      connected();
      live.session.setMuted(true);
      live.session.setMuted(false);
      expect(live.onListening).toHaveBeenCalledTimes(1);
      expect(live.peer.playReadyCue).toHaveBeenCalledOnce();
    },
  );

  it("opts desktop into voice callbacks independently of the five-second phone timer", async () => {
    const desktop = await start("env:desktop", { voiceCallbacks: true });
    const query = new URL(desktop.socket.url).searchParams;
    expect(query.get("voiceCallbacks")).toBe("1");
    expect(query.has("timedCallback")).toBe(false);
    const ordinary = await start("env:ordinary");
    expect(new URL(ordinary.socket.url).searchParams.has("voiceCallbacks")).toBe(false);
  });

  it("suppresses the automatic watch on confirmed schedules, updates and before a callback handoff", async () => {
    const onCallbackScheduled = vi.fn();
    const phone = await start("env:schedule", {
      onCallbackScheduled,
      onCallbackRequest: () => true,
    });
    const query = new URL(phone.socket.url).searchParams;
    expect(query.get("voiceCallbacks")).toBe("1");
    expect(query.get("timedCallback")).toBe("1");
    phone.receive({ type: "callback", action: "schedule", id: "one" });
    phone.receive({ type: "callback", action: "update", id: "one" });
    phone.receive({ type: "callback", action: "cancel", id: "one" });
    phone.receive({ type: "callback", action: "schedule" });
    expect(onCallbackScheduled).toHaveBeenCalledTimes(2);
    onCallbackScheduled.mockClear();
    phone.send.mockResolvedValue("started");
    const handoff = {
      type: "tool",
      tool: "send_to_agent",
      callId: "work",
      callback: true,
      message: "Build it and call me",
    };
    phone.receive(handoff);
    phone.receive(handoff);
    phone.receive({ ...handoff, callId: "other", callback: false });
    expect(onCallbackScheduled).toHaveBeenCalledOnce();
    expect(onCallbackScheduled).toHaveBeenCalledBefore(phone.send);
    expect(phone.send).toHaveBeenCalledTimes(2);
  });

  it("plays the prepared callback sound once on audio connection before requesting speech", async () => {
    const live = await start("env:pickup", { callback: true });
    live.receive({ type: "history", protocol: 2, items: [], delegationReceipts: true });
    expect(live.peer.playReadyCue).not.toHaveBeenCalled();
    live.events.connected();
    expect(live.peer.playReadyCue).toHaveBeenCalledOnce();
    expect(live.peer.playReadyCue.mock.calls[0]?.[0]).toBe(
      live.peer.prepareReadyCue.mock.calls[0]?.[0],
    );
    expect(live.onListening).not.toHaveBeenCalled();
    live.events.data(JSON.stringify({ type: "session.started" }));
    live.events.connected();
    live.events.data(JSON.stringify({ type: "output_audio_buffer.started" }));
    live.events.data(JSON.stringify({ type: "output_audio_buffer.started" }));
    expect(live.peer.playReadyCue).toHaveBeenCalledOnce();
    expect(live.onListening).toHaveBeenCalledOnce();
    expect(
      live.sent.filter((entry) => JSON.stringify(entry).includes("firstOutputAt")),
    ).toHaveLength(1);
  });

  it("includes only the callback reason and summary when answering and notifies a live call", async () => {
    const callbackContext = { reason: "Done", summary: "Build passed", id: "private" };
    const phone = await start("env:answer", { callbackContext });
    const next = { reason: "Blocked", summary: "Permission needed", id: "two" };
    phone.receive({ type: "history", protocol: 2, items: [], delegationReceipts: true });
    expect(phone.session.notifyCallback(next)).toBe(false);
    phone.events.connected();
    phone.events.data(JSON.stringify({ type: "session.started" }));
    expect(phone.sent).toContainEqual({
      type: "listening",
      callback: true,
      reason: "Done",
      summary: "Build passed",
    });
    expect(phone.session.notifyCallback(next)).toBe(true);
    expect(phone.sent.at(-1)).toEqual({ type: "notify_callback", ...next });
    phone.session.stop();
    expect(phone.session.notifyCallback(next)).toBe(false);
  });

  it.each([true, false])(
    "keeps the existing listening frame for calls without context (callback=%s)",
    async (callback) => {
      const live = await start("env:no-context", { callback });
      live.receive({ type: "history", protocol: 2, items: [], delegationReceipts: true });
      live.events.connected();
      live.events.data(JSON.stringify({ type: "session.started" }));
      expect(live.sent).toContainEqual(
        callback ? { type: "listening", callback: true } : { type: "listening" },
      );
    },
  );

  it("waits for unmute and drops late readiness after stop", async () => {
    const live = await start("env:mute");
    live.session.setMuted(true);
    live.events.connected();
    live.events.data(JSON.stringify({ type: "session.started" }));
    expect(live.onListening).not.toHaveBeenCalled();
    expect(live.peer.playReadyCue).not.toHaveBeenCalled();
    live.session.setMuted(false);
    expect(live.onListening).toHaveBeenCalledTimes(1);
    expect(live.peer.playReadyCue).toHaveBeenCalledOnce();
    const stopped = await start("env:late");
    stopped.session.stop();
    stopped.events.connected();
    stopped.events.data(JSON.stringify({ type: "session.started" }));
    expect(stopped.onListening).not.toHaveBeenCalled();
    expect(stopped.peer.playReadyCue).not.toHaveBeenCalled();
  });

  it("animates only audible assistant playback, independently of the mic and transcript", async () => {
    const live = await start("env:waveform");
    const data = (event: object) => live.events.data(JSON.stringify(event));
    const playing = () => Boolean(live.session.getSnapshot().assistantPlaying);
    live.events.connected();
    data({ type: "session.started" });
    live.receive({ type: "investigating", active: true });
    data({ type: "input_transcript.added", item: { text: "Hello" } });
    data({ type: "output_transcript.added" });
    expect(playing()).toBe(false);
    live.session.setMuted(true);
    data({ type: "output_audio_buffer.started" });
    expect(playing()).toBe(true);
    data({ type: "output_audio_buffer.stopped" });
    expect(playing()).toBe(false);
    data({ type: "output_audio_buffer.started" });
    data({ type: "output_audio_buffer.cleared" });
    expect(playing()).toBe(false);
    live.session.setMuted(false);
    data({ type: "output_audio_buffer.started" });
    data({ type: "turn.done", turn: { id: "stop", role: "user", transcript: "Stop talking" } });
    expect(playing()).toBe(false);
  });

  it("plays one spaced cue at a time only during quiet investigations, even with the mic muted", async () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const live = await start("env:thinking");
    const data = (event: object) => live.events.data(JSON.stringify(event));
    const play = live.peer.playThinkingCue;
    live.receive({ type: "investigating", active: true });
    vi.advanceTimersByTime(2000);
    expect(play).not.toHaveBeenCalled();
    live.events.connected();
    data({ type: "session.started" });
    vi.advanceTimersByTime(500);
    live.receive({ type: "investigating", active: true });
    vi.advanceTimersByTime(1000);
    expect(play).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(5000);
    expect(play).toHaveBeenCalledTimes(2);

    const turn = { id: "answer", role: "assistant" };
    data({ type: "turn.created", turn });
    expect(live.peer.stopThinkingCue).toHaveBeenCalledOnce();
    live.session.setMuted(true);
    data({ type: "output_transcript.added" });
    vi.advanceTimersByTime(8000);
    expect(play).toHaveBeenCalledTimes(2);
    data({ type: "output_audio_buffer.started" });
    data({ type: "turn.done", turn });
    vi.advanceTimersByTime(3000);
    expect(play).toHaveBeenCalledTimes(2);
    data({ type: "output_audio_buffer.stopped" });
    vi.advanceTimersByTime(1000);
    expect(play).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(500);
    expect(play).toHaveBeenCalledTimes(3);
    data({ type: "output_transcript.added" });
    expect(live.peer.stopThinkingCue).toHaveBeenCalledTimes(2);
    live.receive({ type: "investigating", active: false });
    vi.advanceTimersByTime(8000);
    expect(play).toHaveBeenCalledTimes(3);
  });

  it("cancels the cue on stop speech, delegation cancellation and hang-up", async () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const live = await start("env:quiet");
    const data = (event: object) => live.events.data(JSON.stringify(event));
    live.events.connected();
    data({ type: "session.started" });
    data({ type: "delegation.created" });
    vi.advanceTimersByTime(1500);
    expect(live.peer.playThinkingCue).toHaveBeenCalledOnce();
    data({ type: "input_transcript.added", item: { text: "stop speaking" } });
    expect(live.peer.stopThinkingCue).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(8000);
    expect(live.peer.playThinkingCue).toHaveBeenCalledOnce();
    data({ type: "turn.done", turn: { role: "user", id: "next", transcript: "Any news?" } });
    vi.advanceTimersByTime(1500);
    expect(live.peer.playThinkingCue).toHaveBeenCalledTimes(2);
    data({ type: "delegation.cancelled" });
    expect(live.peer.stopThinkingCue).toHaveBeenCalledTimes(2);
    data({ type: "delegation.created" });
    live.session.stop();
    vi.advanceTimersByTime(8000);
    expect(live.peer.playThinkingCue).toHaveBeenCalledTimes(2);
  });

  it("settles a request that joined the running turn when that turn ends, and reopens one that gets its own", async () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const live = await start("env:joined");
    const data = (event: object) => live.events.data(JSON.stringify(event));
    const ask = (id: string) =>
      data({
        type: "delegation.created",
        item: { id, content: [{ type: "input_text", text: id }] },
      });
    const turn = (active: boolean, id: string) =>
      live.receive({
        type: "investigating",
        active,
        groupId: "turn-" + id,
        ...(active && { handoffId: id }),
      });
    const running = () => {
      const { delegateActivity, investigating } = live.session.getSnapshot();
      return buildVoiceTimeline([], delegateActivity, investigating).flatMap((row) =>
        row.kind === "work" && row.running ? [row.id] : [],
      );
    };
    live.events.connected();
    data({ type: "session.started" });
    live.receive({ type: "history", protocol: 2, items: [], delegationReceipts: true });
    ask("task");
    turn(true, "task");
    // The provider adds this to the running turn, so the host never reports a turn for it.
    ask("send it");
    data({ type: "delegation.context.appended", delegation_item_id: "send it" });
    vi.advanceTimersByTime(1500);
    expect(running()).toEqual(["work:task", "work:send it"]);
    expect(live.peer.playThinkingCue).toHaveBeenCalledOnce();
    turn(false, "task");
    expect(running()).toEqual([]);
    expect(live.session.getSnapshot().investigating).toBe(false);
    expect(live.peer.stopThinkingCue).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(60_000);
    expect(live.peer.playThinkingCue).toHaveBeenCalledOnce();

    turn(true, "send it");
    expect(running()).toEqual(["work:send it"]);
    vi.advanceTimersByTime(1500);
    expect(live.peer.playThinkingCue).toHaveBeenCalledTimes(2);
    turn(false, "send it");
    expect(running()).toEqual([]);
  });

  it("reports only correlated voice receipts to a supporting host", async () => {
    const live = await start("env:receipt");
    live.receive({ type: "history", protocol: 2, items: [], delegationReceipts: true });
    live.events.data(
      JSON.stringify({
        type: "delegation.created",
        item: { id: "one", handoff_id: "handoff_1", content: [] },
      }),
    );
    live.events.data(
      JSON.stringify({ type: "delegation.context.appended", delegation_item_id: "one" }),
    );
    expect(live.session.getSnapshot().investigating).toBe(true);
    expect(live.sent.at(-1)).toEqual({ type: "delegation", id: "one", cancelled: false });
    live.events.data(JSON.stringify({ type: "delegation.cancelled", delegation_item_id: "one" }));
    expect(live.sent.at(-1)).toEqual({ type: "delegation", id: "one", cancelled: true });
  });

  it("keeps overlapping work anchored to speech across late results, cancellation and hang-up", async () => {
    const key = "env:inline";
    const live = await start(key);
    live.receive({ type: "history", protocol: 2, items: [], delegationReceipts: true });
    const data = (event: object) => live.events.data(JSON.stringify(event));
    const rows = () => {
      const { delegateActivity, investigating } = live.session.getSnapshot();
      return buildVoiceTimeline(voiceMessages(key), delegateActivity, investigating);
    };
    for (const id of ["a", "b"]) {
      data({ type: "turn.done", turn: { role: "user", id, transcript: "Check " + id } });
      data({
        type: "delegation.created",
        item: { id, content: [{ type: "input_text", text: "check " + id }] },
      });
      live.receive({ type: "investigating", active: true, groupId: "turn-" + id, handoffId: id });
      live.receive({
        type: "delegate",
        kind: "tool",
        groupId: "turn-" + id,
        id: "tool-" + id,
        text: "search",
        status: "running",
      });
    }
    expect(rows().map((row) => row.kind)).toEqual(["message", "work", "message", "work"]);
    live.receive({
      type: "delegate",
      kind: "tool",
      groupId: "turn-a",
      id: "tool-a",
      text: "search",
      status: "completed",
      detail: "Found a",
      arguments: "secret",
    });
    live.receive({ type: "delegate", kind: "response", groupId: "turn-a", id: "reply", text: "A" });
    live.receive({ type: "investigating", active: false, groupId: "turn-a" });
    expect(rows()[1]).toMatchObject({
      id: "work:a",
      running: false,
      durationMs: expect.any(Number),
      items: [
        // Shown even though the user also spoke it.
        { kind: "request", text: "check a" },
        { kind: "tool", text: "search", label: "Search", detail: "Found a" },
        { kind: "response", text: "A" },
      ],
    });
    expect(rows()[3]).toMatchObject({ id: "work:b", running: true });
    data({ type: "delegation.cancelled", delegation_item_id: "b" });
    expect(rows()[3]).toMatchObject({ running: false });
    live.session.stop();
    expect(rows()).toHaveLength(4);
    expect(JSON.stringify(rows())).not.toContain("secret");
  });

  it.each([true, undefined])(
    "sends a request with its anchor only to a host that saves work (workHistory=%s)",
    async (workHistory) => {
      const key = "env:request-" + workHistory;
      const live = await start(key);
      live.receive({ type: "history", protocol: 2, items: [], workHistory });
      const data = (event: object) => live.events.data(JSON.stringify(event));
      data({ type: "turn.done", turn: { role: "user", id: "ask", transcript: "Check it" } });
      data({
        type: "delegation.created",
        item: {
          id: "job",
          content: [
            { type: "input_text", text: "Look it up" },
            { type: "private", text: "hidden" },
          ],
        },
      });
      const requests = live.sent.filter((message) =>
        JSON.stringify(message).includes("delegation_request"),
      );
      const [local] = voiceActivity(key);
      expect(requests).toEqual(
        workHistory
          ? [
              {
                type: "delegation_request",
                id: "job",
                text: "Look it up",
                afterMessageId: "voice:ask",
                createdAt: local?.createdAt,
              },
            ]
          : [],
      );

      const anchor = { createdAt: "2026-01-01T00:00:00.000Z", afterMessageId: null };
      const request = { type: "delegate", kind: "request", ...anchor };
      live.receive({ ...request, id: "job", groupId: "job", text: "Look it up [redacted]" });
      live.receive({ ...request, id: "host", groupId: "host", text: "From the host" });
      expect(voiceActivity(key)).toEqual([
        { ...local, text: "Look it up [redacted]" },
        { id: "host", kind: "request", text: "From the host", groupId: "host", ...anchor },
      ]);
    },
  );

  it("keeps work after hang-up, and on rejoin merges saved work without duplicates or losing live items", async () => {
    const key = "env:rejoin";
    const tool = { type: "delegate", kind: "tool", id: "tool-a", text: "search" };
    const delegate = (live: Awaited<ReturnType<typeof start>>, id: string) =>
      live.events.data(
        JSON.stringify({
          type: "delegation.created",
          item: { id, content: [{ type: "input_text", text: "Look up " + id }] },
        }),
      );
    const first = await start(key);
    first.receive({ type: "history", protocol: 2, items: [], delegationReceipts: true });
    delegate(first, "a");
    first.receive({ ...tool, status: "running" });
    first.session.stop();
    const kept = voiceActivity(key);
    expect(kept).toMatchObject([
      { id: "a", groupId: "a", completedAt: expect.any(String) },
      { id: "tool-a", groupId: "a", status: "running" },
    ]);
    expect(voiceActivity("other:rejoin")).toEqual([]);

    const old = await start(key);
    old.receive({ type: "history", protocol: 2, items: [], delegationReceipts: true });
    expect(voiceActivity(key)).toBe(kept);
    old.session.stop();

    const next = await start(key);
    const history = {
      type: "history",
      protocol: 2,
      items: [],
      delegationReceipts: true,
      activity: [
        {
          id: "before",
          kind: "request",
          text: "Cut short",
          groupId: "before",
          afterMessageId: null,
          createdAt: "2026-01-01T00:00:00.000Z",
          completedAt: "2026-01-01T00:00:01.000Z",
        },
        { ...kept[0], text: "Saved copy" },
        { ...kept[1], status: "completed", detail: "Found a", arguments: "secret" },
      ],
    };
    next.receive(history);
    expect(next.session.getSnapshot().delegateActivity).toBeUndefined();
    delegate(next, "b");
    next.receive({ ...tool, id: "tool-b", status: "completed", detail: "Found b" });
    const live = voiceActivity(key);
    next.receive({
      ...history,
      activity: [
        ...history.activity,
        ...live.slice(-2).map((item) => ({
          ...item,
          status: "interrupted",
          completedAt: "2026-01-01T00:00:02.000Z",
        })),
      ],
    });
    expect(voiceActivity(key)).toMatchObject([
      { id: "before" },
      { id: "a", text: "Saved copy" },
      { id: "tool-a", status: "completed", detail: "Found a" },
      { id: "b" },
      { id: "tool-b", status: "completed", detail: "Found b" },
    ]);
    expect(voiceActivity(key)).toHaveLength(5);
    expect(JSON.stringify(voiceActivity(key))).not.toContain("secret");
    expect(next.session.getSnapshot().delegateActivity?.map((item) => item.id)).toEqual([
      "b",
      "tool-b",
    ]);
    expect(
      buildVoiceTimeline(voiceMessages(key), voiceActivity(key), true).map(
        (row) => row.kind === "work" && [row.id, row.running],
      ),
    ).toEqual([
      ["work:before", false],
      ["work:a", false],
      ["work:b", true],
    ]);
  });

  it.each([
    ["send_to_agent", "Send message"],
    ["web_search", "Web search"],
    ["inspect_source", "Inspect source"],
    ["mcp__linear__list_issues", "List issues"],
    ["linear.getIssue", "Get issue"],
    ["mcp__t3-code__t3_thread_read", "Read a T3 thread"],
  ])("labels the %s tool and keeps its key", (text, label) => {
    const tool = { id: "tool", kind: "tool", text } as const;
    const item = () => {
      const [row] = buildVoiceTimeline([], [tool]);
      if (row?.kind !== "work" || row.items[0]?.kind !== "tool") throw new Error("No tool row");
      return row.items[0];
    };
    expect(item().text).toBe(text);
    expect(mSource(item().label)).toBe(label);
    // A transcript update must not re-render unchanged rows.
    expect(item()).toBe(item());
  });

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
    expect(JSON.stringify(live.session.getSnapshot().delegateActivity)).not.toMatch(
      /secret|private|hidden/,
    );
    expect(live.session.getSnapshot().delegateActivity).toMatchObject([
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

  it("turns off the passive reply call before ending a relay", async () => {
    const onCallbackScheduled = vi.fn();
    const live = await start("env:relay", { onCallbackScheduled });
    live.events.connected();
    live.receive({ type: "tool", tool: "end_call", callId: "end", suppressReplyCallback: true });
    expect(onCallbackScheduled).toHaveBeenCalledBefore(live.peer.close);
    expect(live.sent.at(-1)).toMatchObject({ callId: "end", ended: true });
  });

  it("keeps listening on refusal and suppresses passive callbacks before a transfer hang-up", async () => {
    const onCallbackScheduled = vi.fn();
    const live = await start("env:transfer", { transferFrom: "iphone", onCallbackScheduled });
    live.events.connected();
    expect(new URL(live.socket.url).searchParams.get("transferFrom")).toBe("iphone");
    live.receive({ type: "transfer_error", message: "Unavailable" });
    expect(live.session.getSnapshot().error).toBe("Unavailable");
    expect(live.peer.close).not.toHaveBeenCalled();
    live.receive({ type: "tool", tool: "end_call", callId: "t", transfer: true });
    expect(onCallbackScheduled).toHaveBeenCalledBefore(live.peer.close);
    expect(live.sent.at(-1)).toMatchObject({ callId: "t", ended: true });
  });

  it.each([
    { end: "the End button", connected: true, cues: 1 },
    { end: "end_call", connected: true, cues: 1 },
    { end: "the End button", connected: false, cues: 0 },
    { end: "end_call", connected: false, cues: 0 },
    { end: "a lost connection", connected: true, cues: 1 },
    { end: "a host error", connected: true, cues: 1 },
    { end: "a host error", connected: false, cues: 0 },
  ])("closes with $cues hang-up cues on $end (connected=$connected)", async (row) => {
    const live = await start("env:hang-up-cue");
    live.events.connected();
    if (row.connected) live.events.data('{"type":"session.started"}');
    if (row.end === "end_call") live.receive({ type: "tool", tool: "end_call", callId: "end" });
    else if (row.end === "a lost connection") live.events.disconnected();
    else if (row.end === "a host error") live.receive({ type: "error", message: "Failed" });
    live.session.stop();
    expect(live.peer.close.mock.calls).toEqual([[row.cues ? expect.any(Uint8Array) : undefined]]);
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
    live.events.connected();
    live.events.data('{"type":"session.started"}');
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
    live.events.connected();
    live.events.data('{"type":"session.started"}');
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

  describe("playback receipts", () => {
    const begin = async (key: string, playbackReceipts?: boolean) => {
      const live = await start("env:" + key);
      live.receive({ type: "history", protocol: 2, items: [], playbackReceipts });
      const data = (event: object) => live.events.data(JSON.stringify(event));
      const buffer = (type: string) => data({ type: "output_audio_buffer." + type });
      const created = (id: string) =>
        data({ type: "turn.created", turn: { id, role: "assistant" } });
      const done = (id: string) =>
        data({
          type: "turn.done",
          turn: { id, role: "assistant", transcript: "The build passed." },
        });
      const receipts = () =>
        live.sent.filter(
          (message) =>
            typeof message === "object" &&
            message !== null &&
            "type" in message &&
            message.type === "playback",
        );
      return { live, data, buffer, created, done, receipts };
    };
    const receipt = (id: string, played: boolean) => ({
      type: "playback",
      id: "voice:" + id,
      played,
    });

    it("confirms a reply only once its audio drains, after sending its turn", async () => {
      const { live, buffer, created, done, receipts } = await begin("played", true);
      created("a");
      buffer("started");
      buffer("stopped");
      buffer("started");
      done("a");
      expect(receipts()).toEqual([]);
      buffer("stopped");
      buffer("stopped");
      expect(receipts()).toEqual([receipt("a", true)]);
      expect(live.sent.slice(-2)).toMatchObject([
        { type: "turn", id: "voice:a" },
        receipt("a", true),
      ]);
    });

    it("does not confirm an earlier silent reply from the next reply's audio", async () => {
      const { buffer, created, done, receipts } = await begin("silent", true);
      created("a");
      done("a");
      created("b");
      buffer("started");
      done("b");
      buffer("stopped");
      expect(receipts()).toEqual([receipt("b", true)]);
    });

    it.each(["cleared", "stop speech", "hang-up", "muted speaker"])(
      "reports a reply cut off by %s as not played",
      async (cause) => {
        const { live, data, buffer, created, done, receipts } = await begin(cause, true);
        created("a");
        buffer("started");
        done("a");
        if (cause === "cleared") buffer("cleared");
        else if (cause === "hang-up") live.session.stop();
        else if (cause === "stop speech")
          data({ type: "turn.done", turn: { id: "u", role: "user", transcript: "Stop talking" } });
        else {
          live.events.audio?.({ speakerMuted: 1 });
          buffer("stopped");
        }
        expect(receipts()).toEqual([receipt("a", false)]);
      },
    );

    it("sends nothing without playback events or to an older host", async () => {
      const quiet = await begin("no-events", true);
      quiet.created("a");
      quiet.done("a");
      quiet.data({
        type: "turn.done",
        turn: { id: "u", role: "user", transcript: "Stop talking" },
      });
      quiet.live.session.stop();
      expect(quiet.receipts()).toEqual([]);
      const older = await begin("older");
      older.created("a");
      older.buffer("started");
      older.done("a");
      older.buffer("stopped");
      expect(older.receipts()).toEqual([]);
    });
  });

  describe("connection trouble", () => {
    const connect = async (key: string) => {
      vi.useFakeTimers();
      onTestFinished(() => void vi.useRealTimers());
      const live = await start("env:" + key);
      live.receive({ type: "history", protocol: 2, items: [] });
      const codes = () =>
        live.sent.flatMap((message) =>
          typeof message === "object" && message !== null && "metrics" in message
            ? [message.metrics]
            : [],
        );
      const ready = () => {
        live.events.connected();
        live.events.data('{"type":"session.started"}');
      };
      return { ...live, codes, ready };
    };

    it("keeps the same call through a short network loss", async () => {
      const { session, events, peer, codes, ready } = await connect("recover");
      ready();
      events.unstable?.(false);
      events.unstable?.(true);
      events.unstable?.(true);
      vi.advanceTimersByTime(9000);
      events.unstable?.(false);
      vi.advanceTimersByTime(60_000);
      expect(session.getSnapshot()).toMatchObject({ state: "listening", error: null });
      expect(peer.close).not.toHaveBeenCalled();
      expect(codes()).toEqual([{ connectionUnstable: 1 }, { connectionRecovered: 1 }]);
    });

    it("ends the call once when the network does not return", async () => {
      const { session, events, peer, codes, ready } = await connect("lost");
      ready();
      events.unstable?.(true);
      vi.advanceTimersByTime(10_000);
      expect(session.getSnapshot()).toMatchObject({
        state: "off",
        error: expect.stringContaining("disconnected"),
      });
      expect(peer.close).toHaveBeenCalledOnce();
      expect(codes()).toEqual([{ connectionUnstable: 1 }, { connectionLost: 1 }]);
    });

    it("hangs up at once during a network loss and stays off", async () => {
      const { session, events, peer, codes, ready } = await connect("hang-up");
      ready();
      events.unstable?.(true);
      session.stop();
      events.unstable?.(false);
      vi.advanceTimersByTime(60_000);
      expect(session.getSnapshot()).toMatchObject({ state: "off", error: null });
      expect(peer.close).toHaveBeenCalledOnce();
      expect(codes()).toEqual([{ connectionUnstable: 1 }]);
    });

    it("saves why a call never connected without saving error text", async () => {
      const cancelled = await connect("cancelled");
      cancelled.session.stop();
      expect(cancelled.codes()).toEqual([{ endedBeforeConnect: 1 }]);
      expect(cancelled.session.getSnapshot().error).toBeNull();

      const late = await connect("timeout");
      vi.advanceTimersByTime(30_000);
      expect(late.codes()).toEqual([{ connectTimeout: 1 }]);

      const refused = await connect("answer");
      refused.peer.answer.mockRejectedValueOnce(new Error("private detail"));
      refused.receive({ type: "answer", sdp: "bad" });
      await vi.advanceTimersByTimeAsync(0);
      expect(refused.codes()).toEqual([{ answerFailed: 1 }]);
      expect(refused.session.getSnapshot().error).toBe("Could not connect voice audio. Try again.");
      expect(JSON.stringify(refused.sent)).not.toContain("private detail");
    });

    it.each([
      [1013, "Voice is busy on this host. End another call and try again."],
      [1006, "Could not connect voice. Try again."],
    ])("explains a host that closes with %s before the call starts", async (code, error) => {
      const { session, socket } = await connect("close-" + code);
      socket.onclose({ code });
      expect(session.getSnapshot()).toMatchObject({ state: "off", error });
    });
  });

  it("reports audio metrics only while connected to a companion", async () => {
    const live = await start("env:metrics");
    live.events.connected();
    live.events.data('{"type":"session.started"}');
    live.events.audio?.({ jitterMs: 1 });
    live.receive({ type: "history", protocol: 2, items: [] });
    const metrics = { jitterMs: 15, packetsLost: 2 };
    live.events.audio?.(metrics);
    live.session.stop();
    live.events.audio?.({ jitterMs: 20 });
    expect(live.sent.slice(1)).toEqual([{ type: "audio", metrics }]);
  });
});

it.each([true, false])(
  "acknowledges only armed callbacks, without sending or disconnecting (armed=%s)",
  async (armed) => {
    const arm = vi.fn(() => armed);
    const phone = await start("env:callback", { onCallbackRequest: arm });
    expect(new URL(phone.socket.url).searchParams.get("timedCallback")).toBe("1");
    const request = { type: "tool", tool: "callback_after_hangup", callId: "cb" };
    phone.receive(request);
    phone.receive(request);
    expect(arm).toHaveBeenCalledTimes(1);
    expect(phone.sent.at(-1)).toMatchObject({ type: "result", callId: "cb", ok: armed, armed });
    expect(phone.send).not.toHaveBeenCalled();
    expect(phone.peer.close).not.toHaveBeenCalled();
  },
);
