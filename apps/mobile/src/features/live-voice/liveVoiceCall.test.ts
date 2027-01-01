import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { showLiveVoiceCall, syncCallMute } from "./liveVoiceCall";
import type { CallbackEvent } from "./voiceCallback";

function phone(
  options: {
    start?: (id: string) => Promise<void>;
    prompt?: Promise<unknown>;
    visible?: boolean;
    supported?: boolean;
  } = {},
) {
  const listeners = new Set<{ name: string; receive: (event: CallbackEvent) => void }>();
  const start = vi.fn(options.start ?? (async () => {}));
  const end = vi.fn(async (_id: string) => {});
  const stop = vi.fn();
  const mute = vi.fn();
  let visible = options.visible ?? true;
  const waiting = new Set<() => void>();
  const call = showLiveVoiceCall({
    native: {
      ...(options.supported !== false && { startLiveVoiceCall: start, endLiveVoiceCall: end }),
      addListener(name: string, receive: (event: CallbackEvent) => void) {
        const entry = { name, receive };
        listeners.add(entry);
        return { remove: () => listeners.delete(entry) };
      },
    },
    uuid: () => "abc",
    stop,
    mute,
    ...(options.prompt && {
      android: {
        askForNotifications: async () => options.prompt,
        isVisible: () => visible,
        onVisible(listener: () => void) {
          waiting.add(listener);
          return { remove: () => waiting.delete(listener) };
        },
      },
    }),
  });
  return {
    call,
    start,
    end,
    stop,
    mute,
    listeners,
    waiting,
    event(name: string, action: CallbackEvent["action"], id = "ABC") {
      for (const entry of listeners) if (entry.name === name) entry.receive({ id, action });
    },
    show() {
      visible = true;
      for (const listener of waiting) listener();
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});
const settle = () => vi.advanceTimersByTimeAsync(0);

it("holds the iOS microphone until CallKit settles, and a refusal only removes the call UI", async () => {
  const system = Promise.withResolvers<void>();
  const live = phone({ start: () => system.promise });
  const ready = vi.fn();
  void live.call?.ready.then(ready);
  await settle();
  expect(live.start).toHaveBeenCalledExactlyOnceWith("abc");
  expect(ready).not.toHaveBeenCalled();
  system.reject(new Error("Refused"));
  await settle();
  expect(ready).toHaveBeenCalledOnce();
  expect(live.stop).not.toHaveBeenCalled();
});

it("stops and mutes the voice call from the system controls of this call only", () => {
  const live = phone();
  live.event("onVoiceCallback", "mute", "other");
  live.event("onLiveVoiceCallEnded", "end", "other");
  expect(live.mute).not.toHaveBeenCalled();
  expect(live.stop).not.toHaveBeenCalled();
  live.event("onVoiceCallback", "mute");
  live.event("onVoiceCallback", "unmute");
  expect(live.mute.mock.calls).toEqual([[true], [false]]);
  live.event("onLiveVoiceCallEnded", "end");
  expect(live.stop).toHaveBeenCalledOnce();
});

it("ends the system call once, even while it is starting", () => {
  const live = phone({ start: () => new Promise(() => {}) });
  live.call?.release();
  live.call?.release();
  expect(live.end).toHaveBeenCalledExactlyOnceWith("abc");
  expect(live.listeners.size).toBe(0);
});

it("does nothing on older native builds", () => {
  const live = phone({ supported: false });
  expect(live.call).toBeUndefined();
  expect(live.listeners.size).toBe(0);
});

it.each(["granted", "refused"])(
  "lets Android connect during the notification prompt, then starts while visible (%s)",
  async (answer) => {
    const prompt = Promise.withResolvers<void>();
    const live = phone({ prompt: prompt.promise, visible: false });
    await live.call?.ready;
    expect(live.start).not.toHaveBeenCalled();
    if (answer === "granted") prompt.resolve();
    else prompt.reject(new Error("No activity"));
    await settle();
    expect(live.start).not.toHaveBeenCalled();
    live.show();
    await settle();
    expect(live.start).toHaveBeenCalledExactlyOnceWith("abc");
    expect(live.waiting.size).toBe(0);
  },
);

it.each(["prompt", "background"])("never starts after a hang-up during the %s", async (phase) => {
  const prompt = Promise.withResolvers<void>();
  const live = phone({ prompt: prompt.promise, visible: false });
  if (phase === "background") {
    prompt.resolve();
    await settle();
    expect(live.waiting.size).toBe(1);
  }
  live.call?.release();
  prompt.resolve();
  await settle();
  expect(live.start).not.toHaveBeenCalled();
  expect(live.end).not.toHaveBeenCalled();
  expect(live.waiting.size).toBe(0);
});

function muteSync(ready?: Promise<void>) {
  const requests: Array<{ muted: boolean; done: PromiseWithResolvers<void> }> = [];
  let mic = false;
  const sync = syncCallMute({
    native: {
      setVoiceCallMuted(_id, muted) {
        const done = Promise.withResolvers<void>();
        requests.push({ muted, done });
        return done.promise;
      },
    },
    id: "abc",
    ...(ready && { ready }),
    mute: (muted) => {
      mic = muted;
    },
  });
  return { sync, requests, sent: () => requests.map((r) => r.muted), micMuted: () => mic };
}

it("sends app mute to the system call after it starts, and never echoes system mute", async () => {
  const started = Promise.withResolvers<void>();
  const { sync, requests, sent, micMuted } = muteSync(started.promise);
  sync.fromApp(true);
  await settle();
  expect(micMuted()).toBe(true);
  expect(sent()).toEqual([]);
  started.resolve();
  await settle();
  expect(sent()).toEqual([true]);
  requests[0]?.done.resolve();
  await settle();
  sync.fromSystem(false);
  sync.fromSystem(true);
  await settle();
  expect(micMuted()).toBe(true);
  expect(sent()).toEqual([true]);
});

it("keeps the newest app change when presses are faster than CallKit", async () => {
  const { sync, requests, sent, micMuted } = muteSync();
  sync.fromApp(true);
  await settle();
  sync.fromApp(false);
  requests[0]?.done.resolve();
  await settle();
  expect(sent()).toEqual([true, false]);
  requests[1]?.done.resolve();
  await settle();
  expect(sent()).toHaveLength(2);
  expect(micMuted()).toBe(false);
});

it("keeps the microphone muted when a system press crosses an app change", async () => {
  const { sync, requests, sent, micMuted } = muteSync();
  sync.fromApp(true);
  await settle();
  sync.fromSystem(false);
  expect(micMuted()).toBe(true);
  requests[0]?.done.resolve();
  await settle();
  sync.fromApp(false);
  await settle();
  sync.fromSystem(true);
  requests[1]?.done.resolve();
  await settle();
  expect(micMuted()).toBe(true);
  expect(sent()).toEqual([true, false, true]);
});

it("mutes again when CallKit refuses an unmute, but not after the call ended", async () => {
  for (const ended of [false, true]) {
    const { sync, requests, micMuted } = muteSync();
    sync.fromSystem(true);
    sync.fromApp(false);
    await settle();
    if (ended) sync.release();
    requests[0]?.done.reject(new Error("Refused"));
    await settle();
    expect(micMuted()).toBe(!ended);
  }
});
