import { createBackdropEngine, type EngineMessage } from "./desktopShaderEngine.js";

// One backdrop shader per worker, as Desktop runs it.
const handle = createBackdropEngine((reply) => self.postMessage(reply, { transfer: [] }));
self.addEventListener("message", (event: MessageEvent<EngineMessage>) => handle(event.data));
