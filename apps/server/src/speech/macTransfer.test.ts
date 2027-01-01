import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Queue from "effect/Queue";
import * as Socket from "effect/socket/Socket";
import * as TestClock from "effect/testing/TestClock";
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
  return { fiber, next, ready, ping: Queue.offer(incoming, '{"type":"ping"}') };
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
