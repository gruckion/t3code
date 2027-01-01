import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import {
  registerLiveVoiceStarter,
  startRegisteredLiveVoice,
  waitForLiveVoiceStarter,
} from "./liveVoice";
import type { VoiceCallback, VoiceCallbackPrompt } from "./voiceCallback";
import { startVoiceTransferReceiver } from "./voiceTransfer";

const CONTEXT = { reason: "The build finished", summary: "All tests passed." };
const status = (value: string, id = "callback-1") => ({
  type: "callback_status",
  id,
  status: value,
});

class Socket {
  static readonly OPEN = 1;
  static all: Socket[] = [];
  readyState = Socket.OPEN;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readonly sent: unknown[] = [];
  readonly close = vi.fn();
  constructor(readonly url: string) {
    Socket.all.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  receive(type: string, id = "offer-1", threadId = "thread-1") {
    this.onmessage?.({ data: JSON.stringify({ type, id, threadId }) });
  }
  offerCallback(id = "callback-1") {
    const message = { type: "offer_callback", id, threadId: "thread-1", ...CONTEXT };
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  get statuses() {
    return this.sent.filter(
      (message) =>
        typeof message === "object" &&
        message !== null &&
        "type" in message &&
        message.type === "callback_status",
    );
  }
}

const flush = () => vi.advanceTimersByTimeAsync(0);
let stop: (() => void) | undefined;

async function receiver() {
  let finishRing = () => {};
  const input = {
    url: vi.fn(async () => "ws://127.0.0.1:3773/ws/voice?wsTicket=once"),
    prepare: vi.fn(async (_threadId: string, _signal: AbortSignal) => true),
    ring: vi.fn(
      (_signal: AbortSignal) =>
        new Promise<void>((resolve) => {
          finishRing = resolve;
        }),
    ),
    start: vi.fn(() => true),
    onStartFailed: vi.fn(),
    callback: {
      speak: vi.fn((_callback: VoiceCallback) => false),
      available: vi.fn(async () => true),
      show: vi.fn((_prompt: VoiceCallbackPrompt | null) => {}),
      ring: vi.fn(async (_signal: AbortSignal) => {}),
      start: vi.fn(
        (_callback: VoiceCallback, _events: { connected: () => void; ended: () => void }) => true,
      ),
    },
    keepAlive: (ping: () => void) => {
      const timer = setInterval(ping, 10_000);
      return () => clearInterval(timer);
    },
  };
  stop = startVoiceTransferReceiver(input);
  await flush();
  const socket = Socket.all[0]!;
  socket.onopen?.();
  const prompt = () => input.callback.show.mock.lastCall?.[0] ?? null;
  return { ...input, socket, prompt, finishRing: () => finishRing() };
}

beforeEach(() => {
  vi.useFakeTimers();
  Socket.all = [];
  vi.stubGlobal("WebSocket", Socket);
});
afterEach(() => {
  stop?.();
  stop = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("rings, then starts the offered thread only after the environment starts it", async () => {
  const call = await receiver();
  expect(call.socket.url).toBe("ws://127.0.0.1:3773/ws/voice?wsTicket=once&mode=voice-transfer");
  call.socket.receive("offer_transfer");
  await flush();
  expect(call.socket.sent).toEqual([{ type: "transfer_ready", id: "offer-1", ok: true }]);
  expect(call.ring).not.toHaveBeenCalled();

  call.socket.receive("start_transfer");
  call.socket.receive("start_transfer");
  // The phone has let go, so a lost socket does not lose the call.
  call.socket.onclose?.();
  await flush();
  expect(call.ring).toHaveBeenCalledOnce();
  expect(call.start).not.toHaveBeenCalled();
  call.finishRing();
  await flush();
  expect(call.start).toHaveBeenCalledExactlyOnceWith("thread-1");
});

it("ignores a start that does not match a live, accepted offer", async () => {
  const call = await receiver();
  call.socket.receive("start_transfer");
  call.socket.receive("offer_transfer");
  // Not accepted yet.
  call.socket.receive("start_transfer");
  await flush();
  call.socket.receive("start_transfer", "offer-2");
  call.socket.receive("start_transfer", "offer-1", "thread-2");
  await vi.advanceTimersByTimeAsync(10_000);
  call.socket.receive("start_transfer");

  call.prepare.mockResolvedValueOnce(false);
  call.socket.receive("offer_transfer", "refused");
  await flush();
  expect(call.socket.sent).toContainEqual({ type: "transfer_ready", id: "refused", ok: false });
  call.socket.receive("start_transfer", "refused");

  call.socket.receive("offer_transfer", "old-socket");
  await flush();
  call.socket.onclose?.();
  await vi.advanceTimersByTimeAsync(1_000);
  Socket.all[1]!.receive("start_transfer", "old-socket");
  await flush();
  expect(call.ring).not.toHaveBeenCalled();
  expect(call.start).not.toHaveBeenCalled();
});

it("pings, backs off while the socket keeps closing, and stops everything on unmount", async () => {
  const call = await receiver();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(call.socket.sent).toEqual([{ type: "ping" }, { type: "ping" }]);

  call.socket.onclose?.();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(Socket.all).toHaveLength(2);
  Socket.all[1]!.onopen?.();
  Socket.all[1]!.onclose?.();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(Socket.all).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(Socket.all).toHaveLength(3);

  const live = Socket.all[2]!;
  live.receive("offer_transfer");
  await flush();
  live.receive("start_transfer");
  stop?.();
  call.finishRing();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(live.close).toHaveBeenCalledOnce();
  expect(call.ring.mock.calls[0]![0].aborted).toBe(true);
  expect(call.start).not.toHaveBeenCalled();
  expect(Socket.all).toHaveLength(3);
});

it("reports a call that could not start here", async () => {
  const call = await receiver();
  call.start.mockReturnValue(false);
  call.socket.receive("offer_transfer");
  await flush();
  call.socket.receive("start_transfer");
  call.finishRing();
  await flush();
  expect(call.onStartFailed).toHaveBeenCalledOnce();
});

it("waits for the thread's composer and gives up when cancelled", async () => {
  const waiting = waitForLiveVoiceStarter("env:a", new AbortController().signal);
  const start = vi.fn();
  const unregister = registerLiveVoiceStarter("env:a", start);
  expect(await waiting).toBe(true);
  // The starter did not open a call, so the transfer did not start.
  expect(startRegisteredLiveVoice("env:a")).toBe(false);
  expect(start).toHaveBeenCalledOnce();
  unregister();

  const cancelled = new AbortController();
  const missing = waitForLiveVoiceStarter("env:a", cancelled.signal);
  cancelled.abort();
  expect(await missing).toBe(false);
});

it("rings for a callback and opens the call with its context only after an answer", async () => {
  const { callback, prepare, prompt, ring, socket } = await receiver();
  socket.offerCallback();
  socket.offerCallback();
  await flush();
  expect(socket.statuses).toEqual([status("ringing")]);
  expect(prompt()).toMatchObject({ reason: CONTEXT.reason });
  expect(prepare).not.toHaveBeenCalled();
  expect(callback.start).not.toHaveBeenCalled();
  // A call moved from the phone cannot take over the prompt.
  socket.receive("offer_transfer", "moved");
  await flush();
  expect(socket.sent).toContainEqual({ type: "transfer_ready", id: "moved", ok: false });

  const { answer, decline } = prompt()!;
  answer();
  answer();
  decline();
  await flush();
  expect(prompt()).toBeNull();
  expect(callback.ring.mock.calls[0]![0].aborted).toBe(true);
  expect(socket.statuses).toEqual([status("ringing"), status("answered")]);
  expect(callback.start).toHaveBeenCalledOnce();
  const [started, events] = callback.start.mock.calls[0]!;
  expect(started).toEqual({ id: "callback-1", threadId: "thread-1", ...CONTEXT });
  events.connected();
  events.ended();
  expect(socket.statuses.slice(2)).toEqual([status("connected")]);
  expect(ring).not.toHaveBeenCalled();
});

it("closes a callback prompt that is declined, unanswered, cancelled or cut off", async () => {
  const { callback, prompt, socket } = await receiver();
  const offer = async (id: string) => {
    socket.offerCallback(id);
    await flush();
    expect(prompt()).not.toBeNull();
    return prompt()!;
  };
  (await offer("no")).decline();
  expect(prompt()).toBeNull();
  await offer("late");
  await vi.advanceTimersByTimeAsync(30_000);
  expect(prompt()).toBeNull();
  const cancelled = await offer("cancelled");
  socket.receive("cancel_callback", "other");
  expect(prompt()).not.toBeNull();
  socket.receive("cancel_callback", "cancelled");
  expect(prompt()).toBeNull();
  cancelled.answer();
  const lost = await offer("lost");
  socket.onclose?.();
  expect(prompt()).toBeNull();
  lost.answer();
  await flush();
  expect(callback.start).not.toHaveBeenCalled();
  expect(socket.statuses).toEqual([
    status("ringing", "no"),
    status("declined", "no"),
    status("ringing", "late"),
    status("missed", "late"),
    status("ringing", "cancelled"),
    status("ringing", "lost"),
  ]);
});

it("hands a callback to the thread's live call and never rings over another", async () => {
  const { callback, prepare, onStartFailed, prompt, socket } = await receiver();
  callback.speak.mockReturnValueOnce(true);
  socket.offerCallback("spoken");
  callback.available.mockResolvedValueOnce(false);
  socket.offerCallback("busy");
  await flush();
  expect(callback.show).not.toHaveBeenCalled();
  expect(socket.statuses).toEqual([status("connected", "spoken"), status("missed", "busy")]);

  // The microphone was taken, or the call ended, after the answer.
  prepare.mockResolvedValueOnce(false);
  socket.offerCallback("taken");
  await flush();
  prompt()!.answer();
  await flush();
  expect(onStartFailed).toHaveBeenCalledOnce();
  socket.offerCallback("dropped");
  await flush();
  prompt()!.answer();
  await flush();
  callback.start.mock.calls[0]![1].ended();
  expect(socket.statuses.slice(2)).toEqual(
    ["taken", "dropped"].flatMap((id) => [
      status("ringing", id),
      status("answered", id),
      status("failed", id),
    ]),
  );
});
