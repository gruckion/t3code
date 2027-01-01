import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import {
  registerLiveVoiceStarter,
  startRegisteredLiveVoice,
  waitForLiveVoiceStarter,
} from "./liveVoice";
import { startVoiceTransferReceiver } from "./voiceTransfer";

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
    keepAlive: (ping: () => void) => {
      const timer = setInterval(ping, 10_000);
      return () => clearInterval(timer);
    },
  };
  stop = startVoiceTransferReceiver(input);
  await flush();
  const socket = Socket.all[0]!;
  socket.onopen?.();
  return { ...input, socket, finishRing: () => finishRing() };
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
