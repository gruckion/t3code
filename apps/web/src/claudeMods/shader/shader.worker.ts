import {
  createBackdropEngine,
  type EngineMessage,
} from "@t3tools/client-runtime/mod-shader-engine";

// One backdrop shader per worker, as Desktop runs it.
const handle = createBackdropEngine((reply) => self.postMessage(reply, { transfer: [] }));
self.addEventListener("message", (event: MessageEvent<EngineMessage>) => handle(event.data));
