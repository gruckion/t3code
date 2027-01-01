import * as Clock from "effect/Clock";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import type * as Socket from "effect/socket/Socket";

const decode = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Union([
      Schema.Struct({ type: Schema.Literal("ping") }),
      Schema.Struct({
        type: Schema.Literal("transfer_ready"),
        id: Schema.String,
        ok: Schema.Boolean,
      }),
    ]),
  ),
);

type Prepare = (threadId: string) => Promise<(() => boolean) | undefined>;

export function makeMacTransfers() {
  let sequence = 0;
  let current: { prepare: Prepare; disconnect: () => void } | undefined;

  const listen = Effect.fn("speech.listenMacTransfers")(function* (socket: Socket.Socket) {
    const writer = yield* socket.writer;
    const reader = yield* socket.reader;
    const context = yield* Effect.context<never>();
    const sync = Effect.runSyncWith(context);
    const run = Effect.runPromiseWith(context);
    const now = () => sync(Clock.currentTimeMillis);
    const outgoing = yield* Queue.dropping<string>(2);
    let lastPing = now();
    let offer: { id: string; at: number; ready: Deferred.Deferred<boolean> } | undefined;

    function disconnect() {
      if (current === connection) current = undefined;
      if (offer) sync(Deferred.succeed(offer.ready, false));
      offer = undefined;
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
          else if (offer?.id === event.id) yield* Deferred.succeed(offer.ready, event.ok);
        }
      }
    });
    const write = Effect.forever(
      Queue.take(outgoing).pipe(Effect.flatMap((data) => writer.write(data))),
    );
    yield* Effect.raceFirst(incoming, write).pipe(
      Effect.ignore,
      Effect.ensuring(Effect.sync(disconnect)),
    );
  });

  return {
    listen,
    prepare: (threadId: string) => current?.prepare(threadId) ?? Promise.resolve(undefined),
  };
}
