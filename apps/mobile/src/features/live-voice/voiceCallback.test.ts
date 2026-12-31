import type { EnvironmentThread } from "@t3tools/client-runtime/state/shell";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { listenForMineRestart } from "./mineRestart";
import { watchVoiceCallback, type CallbackEvent } from "./voiceCallback";

function snapshot(status: string, item?: Record<string, unknown>, blocking = true) {
  return {
    projection: {
      thread: { id: "thread" },
      runs: [{ id: "run", ordinal: 1, status }],
      runtimeRequests: [
        {
          id: "request",
          status: "pending",
          responseCapability: { type: blocking ? "live" : "message" },
        },
      ],
      plans: [{ id: "plan", status: "active" }],
      visibleTurnItems: item
        ? [
            {
              sourceThreadId: "thread",
              visibility: "local",
              item: {
                id: "reply",
                threadId: "thread",
                runId: "run",
                type: "assistant_message",
                phase: "final_answer",
                text: "Done",
                streaming: false,
                status: "completed",
                ...item,
              },
            },
          ]
        : [],
    },
  } as unknown as EnvironmentThread;
}

function phone(
  initial = snapshot("running"),
  options: {
    schedule?: (id: string) => Promise<void>;
    requested?: boolean;
    restart?: (ready: () => void) => () => void;
  } = {},
) {
  vi.useFakeTimers();
  let update: ((thread: EnvironmentThread | null) => void) | undefined;
  let listener: ((event: CallbackEvent) => void) | undefined;
  const answer = vi.fn(() => true);
  const mute = vi.fn();
  const stop = vi.fn();
  const show = vi.fn(async () => {});
  const end = vi.fn();
  const onError = vi.fn();
  const report = vi.fn();
  const watch = watchVoiceCallback({
    focusMessage: "Focus prevented this callback.",
    onError,
    report,
    native: {
      ...(options.schedule && { scheduleVoiceCallback: options.schedule }),
      showVoiceCallback: show,
      endVoiceCallback: end,
      addListener: (_, receive) => {
        listener = receive;
        return {
          remove: () => {
            listener = undefined;
          },
        };
      },
    },
    uuid: () => "abc",
    ...options,
    subscribeThread: (receive) => {
      update = receive;
      receive(initial);
      return () => {
        update = undefined;
      };
    },
    answer,
    mute,
    stop,
  });
  return {
    answer,
    mute,
    stop,
    show,
    end,
    clear: watch.clear,
    pending: () => watch.pending,
    onError,
    report,
    send: (thread: EnvironmentThread | null) => update?.(thread),
    event: (action: CallbackEvent["action"], id = "ABC") => listener?.({ id, action }),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

it("identifies a Focus-filtered callback without claiming it rang or retrying", async () => {
  const schedule = vi.fn(async () => {
    throw new Error(
      "The operation couldn’t be completed. (com.apple.CallKit.error.incomingcall error 3.)",
    );
  });
  const call = phone(undefined, { requested: true, schedule });
  await vi.advanceTimersByTimeAsync(65000);
  expect(call.report.mock.calls).toEqual([["scheduled"], ["filtered-by-focus"]]);
  expect(call.onError).toHaveBeenCalledWith("Focus prevented this callback.");
  expect(call.pending()).toBe(false);
  expect(schedule).toHaveBeenCalledOnce();
  expect(call.show).not.toHaveBeenCalled();
});

it("hands off the countdown at hang-up and never adds a second JavaScript ring", async () => {
  const schedule = vi.fn(async (_id: string) => {});
  const call = phone(undefined, { requested: true, schedule });
  expect(schedule).toHaveBeenCalledExactlyOnceWith("abc");
  call.clear("leave");
  call.clear("disconnect");
  expect(call.end).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(65000);
  expect(call.show).not.toHaveBeenCalled();
  expect(call.report).toHaveBeenCalledWith("accepted");
  call.event("answer");
  expect(call.answer).toHaveBeenCalledOnce();
  call.clear();
  expect(call.end).toHaveBeenCalledExactlyOnceWith("abc");
});

it("rings once five seconds after hang-up when requested, even if a reply arrives", () => {
  const call = phone(undefined, { requested: true });
  vi.advanceTimersByTime(3000);
  call.send(snapshot("completed", {}));
  vi.advanceTimersByTime(1999);
  expect(call.show).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(call.show).toHaveBeenCalledExactlyOnceWith("abc");
  call.event("end");
  call.send(snapshot("failed"));
  vi.advanceTimersByTime(5000);
  expect(call.show).toHaveBeenCalledOnce();
});

it("keeps an explicit request across composer cleanup until CallKit ends it", async () => {
  const call = phone(undefined, { requested: true });
  expect(call.pending()).toBe(true);
  call.clear("disconnect");
  call.clear("leave");
  vi.advanceTimersByTime(4999);
  expect(call.show).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(call.show).toHaveBeenCalledExactlyOnceWith("abc");
  expect(call.report.mock.calls).toEqual([["scheduled"], ["presenting"], ["accepted"]]);
  call.clear("leave");
  expect(call.pending()).toBe(true);
  expect(call.end).not.toHaveBeenCalled();
  call.event("answer");
  expect(call.answer).toHaveBeenCalledOnce();
  expect(call.pending()).toBe(false);
  call.event("end");
  expect(call.stop).toHaveBeenCalledOnce();
  expect(call.report.mock.calls.slice(-2)).toEqual([["answered"], ["ended"]]);
});

it("cancels a requested callback right up to the five-second deadline", () => {
  const call = phone(undefined, { requested: true });
  vi.advanceTimersByTime(4999);
  call.clear();
  expect(call.pending()).toBe(false);
  vi.advanceTimersByTime(5000);
  expect(call.show).not.toHaveBeenCalled();
});

it("seeds old replies and waits for five stable seconds after the latest change", () => {
  const call = phone(snapshot("completed", {}));
  call.send(snapshot("completed", {}));
  vi.advanceTimersByTime(6000);
  expect(call.show).not.toHaveBeenCalled();
  call.send(snapshot("completed", { id: "new" }));
  vi.advanceTimersByTime(4000);
  call.send(snapshot("completed", { id: "new", text: "Corrected" }));
  vi.advanceTimersByTime(4999);
  call.send(snapshot("completed", { id: "new", text: "Corrected" }));
  expect(call.show).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(call.show).toHaveBeenCalledExactlyOnceWith("abc");
  call.event("end");
  call.send(snapshot("failed"));
  vi.advanceTimersByTime(6000);
  expect(call.show).toHaveBeenCalledTimes(1);
  expect(call.answer).not.toHaveBeenCalled();
  expect(call.stop).not.toHaveBeenCalled();
});

it.each([
  snapshot("running", {}),
  snapshot("waiting", {}),
  snapshot("interrupted", {}),
  snapshot("completed", { phase: "commentary" }),
  snapshot("completed", { phase: "partial_answer" }),
  snapshot("completed", { delivery: "async" }),
  snapshot("completed", { streaming: true }),
  snapshot("completed", { threadId: "other" }),
  snapshot("completed", { parentItemId: "child" }),
  snapshot("waiting", { type: "user_input_request", requestId: "request" }, false),
])("cancels a scheduled ring for ineligible updates %#", (thread) => {
  const call = phone();
  call.send(snapshot("completed", {}));
  vi.advanceTimersByTime(4999);
  call.send(thread);
  vi.advanceTimersByTime(5000);
  expect(call.show).not.toHaveBeenCalled();
});

it.each([
  snapshot("failed"),
  snapshot("completed", { type: "proposed_plan", planId: "plan", markdown: "Plan" }),
  snapshot("running", { type: "approval_request", requestId: "request", status: "waiting" }),
  snapshot("waiting", { type: "approval_request", requestId: "request" }),
  snapshot("waiting", { type: "user_input_request", requestId: "request" }),
])(
  "rings for a terminal failure or blocking decision and routes only answered controls %#",
  (thread) => {
    const call = phone();
    call.send(thread);
    vi.advanceTimersByTime(5000);
    expect(call.show).toHaveBeenCalledOnce();
    call.event("answer", "wrong");
    call.event("mute");
    expect(call.answer).not.toHaveBeenCalled();
    expect(call.mute).not.toHaveBeenCalled();
    call.event("answer");
    call.event("answer");
    call.event("mute");
    call.event("unmute");
    call.event("end");
    call.event("end");
    expect(call.answer).toHaveBeenCalledOnce();
    expect(call.mute.mock.calls).toEqual([[true], [false]]);
    expect(call.stop).toHaveBeenCalledOnce();
  },
);

it("clears timers and dismisses a presented call when leaving the thread", () => {
  const pending = phone();
  pending.send(snapshot("failed"));
  pending.clear();
  vi.advanceTimersByTime(5000);
  expect(pending.show).not.toHaveBeenCalled();
  const call = phone();
  call.send(snapshot("failed"));
  vi.advanceTimersByTime(5000);
  call.clear();
  call.event("answer");
  expect(call.answer).not.toHaveBeenCalled();
  expect(call.end).toHaveBeenCalledExactlyOnceWith("abc");
});

it("re-arms on the next hang-up without calling again for the same decision or earlier answer", () => {
  const decision = snapshot("waiting", {
    id: "prompt",
    type: "approval_request",
    requestId: "request",
    status: "waiting",
  });
  const answered = snapshot("completed", {});
  const call = phone({
    ...decision,
    projection: {
      ...decision.projection,
      visibleTurnItems: [
        ...answered.projection.visibleTurnItems,
        ...decision.projection.visibleTurnItems,
      ],
    },
  });
  call.send(decision);
  call.send(answered);
  vi.advanceTimersByTime(5000);
  expect(call.show).not.toHaveBeenCalled();
  call.send(snapshot("completed", { id: "new" }));
  vi.advanceTimersByTime(5000);
  expect(call.show).toHaveBeenCalledOnce();
});

it("never retries a failed CallKit presentation", async () => {
  const call = phone();
  expect(call.pending()).toBe(false);
  call.show.mockRejectedValueOnce(new Error("busy"));
  call.send(snapshot("failed"));
  await vi.advanceTimersByTimeAsync(5000);
  expect(call.report.mock.calls).toEqual([["waiting-for-reply"], ["presenting"], ["failed"]]);
  expect(call.onError).toHaveBeenCalledExactlyOnceWith("busy");
  expect(call.pending()).toBe(false);
  call.event("answer");
  call.send(snapshot("completed", {}));
  vi.advanceTimersByTime(5000);
  expect(call.show).toHaveBeenCalledOnce();
  expect(call.answer).not.toHaveBeenCalled();
});

it("waits for a restarting Mac even if a callback was requested or a reply arrives", () => {
  const cancel = vi.fn();
  const restart = vi.fn<(ready: () => void) => () => void>(() => cancel);
  const call = phone(undefined, { restart, requested: true });
  expect(call.pending()).toBe(false);
  call.clear("disconnect");
  call.send(snapshot("completed", {}));
  vi.advanceTimersByTime(5000);
  call.send(snapshot("failed"));
  vi.advanceTimersByTime(5000);
  expect(call.show).not.toHaveBeenCalled();

  const ready = restart.mock.calls[0]![0];
  ready();
  expect(call.show).toHaveBeenCalledExactlyOnceWith("abc");
  expect(cancel).toHaveBeenCalledOnce();
  call.event("answer");
  call.event("mute");
  call.event("end");
  expect(call.answer).toHaveBeenCalledOnce();
  expect(call.mute).toHaveBeenCalledWith(true);
  expect(call.stop).toHaveBeenCalledOnce();
  ready();
  call.clear();
  expect(call.show).toHaveBeenCalledOnce();
  expect(cancel).toHaveBeenCalledOnce();
});

it("ignores a late restart signal after leaving the thread", () => {
  const cancel = vi.fn();
  const restart = vi.fn<(ready: () => void) => () => void>(() => cancel);
  const call = phone(undefined, { restart });
  call.clear("leave");
  expect(cancel).toHaveBeenCalledOnce();
  restart.mock.calls[0]![0]();
  expect(call.show).not.toHaveBeenCalled();
});

it("releases the restart subscription even when the Mac is already ready", () => {
  const cancel = vi.fn();
  const call = phone(undefined, {
    restart(ready) {
      ready();
      return cancel;
    },
  });
  expect(cancel).toHaveBeenCalledOnce();
  expect(call.show).toHaveBeenCalledOnce();
  call.clear();
  expect(call.end).toHaveBeenCalledExactlyOnceWith("abc");
  expect(cancel).toHaveBeenCalledOnce();
});

it("hangs up once for this Mac, survives disconnection and rings only on verified return", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(1000000);
  const notice = {
    environmentId: "mac",
    id: "operation",
    version: "build",
    expiresAt: 1300000,
    state: "restarting",
  };
  const events = [
    { ...notice, state: "ready" },
    { ...notice, environmentId: "other" },
    { ...notice, expiresAt: 1 },
    notice,
    null,
    { ...notice, state: "ready", version: "previous" },
    { ...notice, state: "ready", id: "other" },
    { ...notice, state: "ready" },
  ];
  const get = vi.fn(async () => {
    const data = events.shift();
    if (!data) throw new Error("disconnected");
    return { status: 200, json: async () => data };
  });
  const ring = vi.fn();
  const stop = vi.fn((watch: (ready: () => void) => () => void) => {
    watch(ring);
  });
  vi.stubGlobal("fetch", get);
  try {
    expect(
      listenForMineRestart("https://example.com/updates/manifest", "mac", stop),
    ).toBeUndefined();
    const leave = listenForMineRestart(
      "https://mine.test.ts.net:8443/updates/manifest",
      "mac",
      stop,
    );
    await vi.advanceTimersByTimeAsync(8900);
    expect(stop).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(stop).toHaveBeenCalledTimes(1);
    leave?.();
    await vi.advanceTimersByTimeAsync(3800);
    expect(ring).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(6000);
    expect(ring).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(8);
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
