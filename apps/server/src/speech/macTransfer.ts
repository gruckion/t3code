import * as Clock from "effect/Clock";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import type * as Socket from "effect/socket/Socket";

import type { callbackStore } from "./callbackStore.ts";

const decode = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Union([
      Schema.Struct({ type: Schema.Literal("ping") }),
      Schema.Struct({
        type: Schema.Literal("transfer_ready"),
        id: Schema.String,
        ok: Schema.Boolean,
      }),
      Schema.Struct({
        type: Schema.Literal("callback_status"),
        id: Schema.String,
        status: Schema.Literals([
          "ringing",
          "answered",
          "connected",
          "missed",
          "failed",
          "declined",
        ]),
      }),
    ]),
  ),
);

type Prepare = (threadId: string) => Promise<(() => boolean) | undefined>;

type Callbacks = Pick<
  ReturnType<typeof callbackStore>,
  "noteMac" | "releaseMac" | "due" | "claim" | "claimed" | "report"
>;

const CALLBACK_ACK_MS = 5000;
const CALLBACK_RING_MS = 45_000;

export function makeMacTransfers(callbacks?: () => Callbacks) {
  let sequence = 0;
  let current: { prepare: Prepare; disconnect: () => void } | undefined;

  const listen = Effect.fn("speech.listenMacTransfers")(function* (socket: Socket.Socket) {
    const writer = yield* socket.writer;
    const reader = yield* socket.reader;
    const context = yield* Effect.context<never>();
    const sync = Effect.runSyncWith(context);
    const run = Effect.runPromiseWith(context);
    const now = () => sync(Clock.currentTimeMillis);
    const outgoing = yield* Queue.dropping<string>(8);
    let lastPing = now();
    let offer: { id: string; at: number; ready: Deferred.Deferred<boolean> } | undefined;
    // The callback this Mac has not answered yet, and every one it was already offered.
    let call: { id: string; at: number; ringing: boolean } | undefined;
    const offered = new Set<string>();

    const sendCallback = (message: { type: string; id: string }) =>
      sync(Queue.offer(outgoing, JSON.stringify(message)));
    const withCallbacks = (use: (store: Callbacks) => void) =>
      Effect.sync(() => callbacks && use(callbacks())).pipe(
        Effect.catchCause((cause) => Effect.logWarning("Mac voice callback failed", { cause })),
      );

    function offerCallback(store: Callbacks) {
      const at = now();
      if (at - lastPing >= 30_000) return;
      store.noteMac();
      if (call) {
        const { id, ringing } = call;
        if (at - call.at < (ringing ? CALLBACK_RING_MS : CALLBACK_ACK_MS)) return;
        if (ringing) store.report(id, "mac", "missed");
        else store.releaseMac();
        call = undefined;
        sendCallback({ type: "cancel_callback", id });
        return;
      }
      if (offer && at - offer.at < 10_000) return;
      const next = store.due("mac").find(({ id }) => !offered.has(id));
      if (!next || !store.claim(next.id, "mac")) return;
      offered.add(next.id);
      call = { id: next.id, at, ringing: false };
      sendCallback({ type: "offer_callback", ...next });
    }

    function callbackStatus(store: Callbacks, id: string, status: string) {
      const answered = status === "answered" || status === "connected";
      // A late answer still takes a call that no phone has claimed.
      if (!store.claimed(id, "mac") && !(answered && store.claim(id, "mac"))) {
        if (answered || status === "ringing") sendCallback({ type: "cancel_callback", id });
        return;
      }
      // A busy Mac reports a missed call it never rang for, so a phone can ring instead.
      if (call?.id === id && !call.ringing && (status === "failed" || status === "missed"))
        store.releaseMac();
      else store.report(id, "mac", status);
      if (call?.id !== id) return;
      if (status === "ringing") call.ringing = true;
      else call = undefined;
    }

    function disconnect() {
      if (current === connection) current = undefined;
      if (offer) sync(Deferred.succeed(offer.ready, false));
      offer = undefined;
      if (call) sync(withCallbacks((store) => store.releaseMac()));
      call = undefined;
      sync(Queue.shutdown(outgoing));
    }

    const prepare: Prepare = async (threadId) => {
      const at = now();
      if (at - lastPing >= 30_000 || (offer && at - offer.at < 10_000)) return;
      const id = String(++sequence);
      const send = (type: string) =>
        sync(Queue.offer(outgoing, JSON.stringify({ type, id, threadId })));
      const ready = sync(Deferred.make<boolean>());
      offer = { id, at, ready };
      const accepted =
        send("offer_transfer") &&
        (await run(
          Deferred.await(ready).pipe(
            Effect.timeoutOption("5 seconds"),
            Effect.map(Option.getOrUndefined),
          ),
        ));
      if (offer?.id !== id) return;
      if (!accepted || now() - at >= 5000 || now() - lastPing >= 30_000) {
        offer = undefined;
        return;
      }
      // The source must finish hanging up before the Mac can start the microphone.
      return () => {
        if (offer?.id !== id) return false;
        offer = undefined;
        return now() - at < 10_000 && now() - lastPing < 30_000 && send("start_transfer");
      };
    };

    const connection = { prepare, disconnect };
    current?.disconnect();
    current = connection;
    // Calls left ringing by a server that stopped.
    yield* withCallbacks((store) => store.releaseMac());
    const incoming = Effect.gen(function* () {
      while (true) {
        const remaining = 30_000 - (now() - lastPing);
        if (remaining <= 0) return;
        const frames = yield* reader.pull.pipe(Effect.timeout(remaining));
        for (const frame of frames) {
          if (typeof frame !== "string" || frame.length > 1024) return;
          const message = decode(frame);
          if (Option.isNone(message)) return;
          const event = message.value;
          if (event.type === "ping") lastPing = now();
          else if (event.type === "callback_status")
            yield* withCallbacks((store) => callbackStatus(store, event.id, event.status));
          else if (offer?.id === event.id) yield* Deferred.succeed(offer.ready, event.ok);
        }
      }
    });
    const write = Effect.forever(
      Queue.take(outgoing).pipe(Effect.flatMap((data) => writer.write(data))),
    );
    const calls = callbacks
      ? Effect.forever(withCallbacks(offerCallback).pipe(Effect.andThen(Effect.sleep("1 second"))))
      : Effect.never;
    yield* Effect.raceAllFirst([incoming, write, calls]).pipe(
      Effect.ignore,
      Effect.ensuring(Effect.sync(disconnect)),
    );
  });

  return {
    listen,
    prepare: (threadId: string) => current?.prepare(threadId) ?? Promise.resolve(undefined),
  };
}
