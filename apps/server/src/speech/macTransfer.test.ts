// oxlint-disable effecttsgo/node-builtin-import -- Exercise the real file store.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Queue from "effect/Queue";
import * as Socket from "effect/socket/Socket";
import * as TestClock from "effect/testing/TestClock";
import { callbackStore } from "./callbackStore.ts";
import { makeMacTransfers } from "./macTransfer.ts";

const connect = Effect.fn(function* (broker: ReturnType<typeof makeMacTransfers>) {
  const incoming = yield* Queue.unbounded<string>();
  const outgoing = yield* Queue.unbounded<string>();
  const opened = yield* Deferred.make<void>();
  const socket = Socket.make({
    reader: Effect.succeed({
      pull: Deferred.succeed(opened, undefined).pipe(
        Effect.andThen(Queue.take(incoming)),
        Effect.map((frame) => [frame] as const),
      ),
      upgrade: () => Effect.void,
    }),
    writer: Effect.succeed({
      write: (frame) => Queue.offer(outgoing, String(frame)).pipe(Effect.asVoid),
      writeAll: () => Effect.void,
    }),
  });
  const fiber = yield* broker.listen(socket).pipe(Effect.scoped, Effect.forkChild);
  yield* Deferred.await(opened);
  const next = Queue.take(outgoing).pipe(Effect.map((data) => JSON.parse(data) as { id: string }));
  const ready = (id: string, ok = true) =>
    Queue.offer(incoming, JSON.stringify({ type: "transfer_ready", id, ok }));
  const status = (id: string, value: string) =>
    Queue.offer(incoming, JSON.stringify({ type: "callback_status", id, status: value })).pipe(
      Effect.andThen(TestClock.adjust(0)),
    );
  return {
    fiber,
    next,
    ready,
    status,
    sent: Queue.size(outgoing),
    ping: Queue.offer(incoming, '{"type":"ping"}'),
  };
});

it.effect("reserves one Mac for one source and starts only on explicit commit", () =>
  Effect.gen(function* () {
    const broker = makeMacTransfers();
    expect(yield* Effect.promise(() => broker.prepare("a"))).toBeUndefined();
    const mac = yield* connect(broker);
    const pending = broker.prepare("a");
    const offer = yield* mac.next;
    expect(offer).toEqual({ type: "offer_transfer", id: expect.any(String), threadId: "a" });
    expect(yield* Effect.promise(() => broker.prepare("b"))).toBeUndefined();
    yield* mac.ready("wrong", false);
    yield* mac.ready(offer.id);
    yield* mac.ready(offer.id, false);
    const commit = yield* Effect.promise(() => pending);
    expect(yield* Effect.promise(() => broker.prepare("b"))).toBeUndefined();
    expect(commit?.()).toBe(true);
    expect(commit?.()).toBe(false);
    expect(yield* mac.next).toEqual({ ...offer, type: "start_transfer" });
    const refused = broker.prepare("b");
    yield* mac.ready((yield* mac.next).id, false);
    expect(yield* Effect.promise(() => refused)).toBeUndefined();
  }),
);

it.effect("expires unanswered and uncommitted offers and closes a stale listener", () =>
  Effect.gen(function* () {
    const broker = makeMacTransfers();
    const mac = yield* connect(broker);
    const pending = broker.prepare("a");
    const old = yield* mac.next;
    yield* TestClock.adjust("5 seconds");
    expect(yield* Effect.promise(() => pending)).toBeUndefined();
    const retry = broker.prepare("a");
    yield* mac.ready(old.id, false);
    yield* mac.ready((yield* mac.next).id);
    const commit = yield* Effect.promise(() => retry);
    yield* TestClock.adjust("10 seconds");
    expect(commit?.()).toBe(false);
    yield* mac.ping;
    yield* TestClock.adjust("20 seconds");
    const final = broker.prepare("b");
    yield* mac.next;
    yield* Fiber.interrupt(mac.fiber);
    expect(yield* Effect.promise(() => final)).toBeUndefined();
    const fresh = yield* connect(broker);
    yield* TestClock.adjust("30 seconds");
    yield* Fiber.join(fresh.fiber);
    expect(yield* Effect.promise(() => broker.prepare("b"))).toBeUndefined();
  }),
);

it.effect("invalidates a ready offer and releases pending prepares on reconnect", () =>
  Effect.gen(function* () {
    const broker = makeMacTransfers();
    const first = yield* connect(broker);
    const pending = broker.prepare("a");
    yield* first.ready((yield* first.next).id);
    const commit = yield* Effect.promise(() => pending);
    const second = yield* connect(broker);
    expect(commit?.()).toBe(false);
    const retry = broker.prepare("b");
    yield* second.next;
    yield* connect(broker);
    expect(yield* Effect.promise(() => retry)).toBeUndefined();
  }),
);

const callbacks = Effect.gen(function* () {
  const dir = yield* Effect.acquireRelease(
    Effect.sync(() => NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-mac-callbacks-"))),
    (path) => Effect.sync(() => NodeFS.rmSync(path, { recursive: true, force: true })),
  );
  const store = callbackStore(dir);
  let sequence = 0;
  return {
    store,
    broker: makeMacTransfers(() => store),
    ready: () => {
      const reason = `Call ${++sequence}`;
      const { id } = store.command(
        "a",
        { action: "schedule", when: "milestone", reason },
        "run",
        "mac",
      ) as { id: string };
      store.command("a", { action: "trigger", id, summary: "Done" });
      return { type: "offer_callback", id, threadId: "a", reason, summary: "Done" };
    },
    status: (id: string) => {
      const { callbacks } = store.command("a", { action: "list" }) as {
        callbacks: { id: string; status: string }[];
      };
      return callbacks.find((call) => call.id === id)?.status;
    },
  };
});

it.effect("rings the Mac once and keeps the answered call through a reconnect", () =>
  Effect.gen(function* () {
    const t = yield* callbacks;
    const mac = yield* connect(t.broker);
    const offer = t.ready();
    yield* TestClock.adjust("1 second");
    expect(yield* mac.next).toEqual(offer);
    expect(t.store.due("phone")).toEqual([]);
    yield* mac.status(offer.id, "ringing");
    yield* mac.status(offer.id, "ringing");
    yield* mac.ping;
    yield* TestClock.adjust("20 seconds");
    expect(t.status(offer.id)).toBe("ringing");
    yield* mac.status(offer.id, "answered");
    const again = yield* connect(t.broker);
    yield* again.status(offer.id, "connected");
    yield* TestClock.adjust("20 seconds");
    expect(t.status(offer.id)).toBe("connected");
    expect(yield* mac.sent).toBe(0);
    expect(yield* again.sent).toBe(0);
  }),
);

it.effect("gives a call the Mac cannot present to a phone and refuses a late answer", () =>
  Effect.gen(function* () {
    const t = yield* callbacks;
    const mac = yield* connect(t.broker);
    const silent = t.ready();
    yield* TestClock.adjust("1 second");
    expect(yield* mac.next).toEqual(silent);
    yield* TestClock.adjust("6 seconds");
    const cancel = { type: "cancel_callback", id: silent.id };
    expect(yield* mac.next).toEqual(cancel);
    expect(t.store.claim(silent.id, "phone")).toBe(true);
    yield* mac.status(silent.id, "answered");
    expect(yield* mac.next).toEqual(cancel);
    expect(t.status(silent.id)).toBe("claimed");

    for (const status of ["failed", "missed"]) {
      const busy = t.ready();
      yield* TestClock.adjust("1 second");
      expect(yield* mac.next).toEqual(busy);
      yield* mac.status(busy.id, status);
      expect(t.store.claim(busy.id, "phone")).toBe(true);
    }

    const dropped = t.ready();
    yield* TestClock.adjust("1 second");
    expect(yield* mac.next).toEqual(dropped);
    yield* mac.status(dropped.id, "ringing");
    yield* Fiber.interrupt(mac.fiber);
    expect(t.store.claim(dropped.id, "phone")).toBe(true);
  }),
);

it.effect("connects a call in the active thread without ringing and takes a late answer", () =>
  Effect.gen(function* () {
    const t = yield* callbacks;
    const mac = yield* connect(t.broker);
    const active = t.ready();
    yield* TestClock.adjust("1 second");
    expect(yield* mac.next).toEqual(active);
    yield* mac.status(active.id, "connected");
    yield* TestClock.adjust("6 seconds");
    expect(t.status(active.id)).toBe("connected");
    expect(yield* mac.sent).toBe(0);

    const late = t.ready();
    yield* TestClock.adjust("1 second");
    expect(yield* mac.next).toEqual(late);
    yield* TestClock.adjust("6 seconds");
    yield* mac.next;
    yield* mac.status(late.id, "answered");
    expect(t.status(late.id)).toBe("answered");
    expect(t.store.claim(late.id, "phone")).toBe(false);
    expect(yield* mac.sent).toBe(0);
  }),
);

it.effect("stops ringing after 45 seconds and never rings a declined call again", () =>
  Effect.gen(function* () {
    const t = yield* callbacks;
    const mac = yield* connect(t.broker);
    const missed = t.ready();
    yield* TestClock.adjust("1 second");
    expect(yield* mac.next).toEqual(missed);
    yield* mac.status(missed.id, "ringing");
    yield* mac.ping;
    yield* TestClock.adjust("25 seconds");
    yield* mac.ping;
    yield* TestClock.adjust("21 seconds");
    expect(yield* mac.next).toEqual({ type: "cancel_callback", id: missed.id });
    expect(t.status(missed.id)).toBe("missed");

    const declined = t.ready();
    yield* TestClock.adjust("1 second");
    expect(yield* mac.next).toEqual(declined);
    yield* mac.status(declined.id, "ringing");
    yield* mac.status(declined.id, "declined");
    yield* TestClock.adjust("5 seconds");
    expect(t.status(declined.id)).toBe("declined");
    expect(yield* mac.sent).toBe(0);
    expect(t.store.due("phone")).toEqual([]);
  }),
);
