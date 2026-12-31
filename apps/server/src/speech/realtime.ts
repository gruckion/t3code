import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Socket from "effect/socket/Socket";

import * as Schema from "effect/Schema";
import { openVoiceHost, type VoiceCompanion } from "./codexVoice.ts";
const encodeEvent = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
let hosts = 0;
export const runRealtimeSocket = Effect.fn("speech.runRealtimeSocket")(function* (
  socket: Socket.Socket,
  companion?: VoiceCompanion,
  supportsControls = false,
) {
  const writer = yield* socket.writer;
  const reader = yield* socket.reader;
  if (hosts >= 3) return yield* writer.write(new Socket.CloseEvent(1013, "Voice busy"));
  const queue = yield* Queue.bounded<object>(16);
  if (companion)
    yield* writer.write(
      yield* encodeEvent({
        type: "history",
        protocol: 2,
        delegationReceipts: true,
        items: companion.history?.restore() ?? companion.initialItems,
      }),
    );
  const host = yield* Effect.acquireRelease(
    Effect.sync(() => {
      const host = openVoiceHost(
        (event) => Queue.offerUnsafe(queue, event),
        companion,
        supportsControls,
      );
      hosts++;
      return host;
    }),
    (host) =>
      Effect.sync(() => {
        hosts--;
        host.close();
      }),
  );
  const incoming = Effect.forever(
    Effect.gen(function* () {
      const frames = yield* reader.pull.pipe(Effect.timeout("40 seconds"));
      for (const frame of frames) {
        if (typeof frame !== "string" || frame.length > 65536)
          return yield* Effect.fail("Invalid voice frame");
        yield* Effect.try({ try: () => host.receive(frame), catch: () => "Invalid voice command" });
      }
    }),
  );
  const outgoing = Effect.gen(function* () {
    while (true) {
      const event = yield* Queue.take(queue);
      yield* writer.write(yield* encodeEvent(event));
      if ("type" in event && event.type === "error") return;
    }
  });
  yield* Effect.raceFirst(incoming, outgoing).pipe(Effect.timeout("60 minutes"), Effect.ignore);
});
