import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { encodeSpeechWav } from "@t3tools/shared/speech";
import * as Schema from "effect/Schema";

const OFFER_LIFETIME_MS = 10_000;
const STABLE_CONNECTION_MS = 10_000;
const MAX_RETRY_MS = 30_000;

const decodeMessage = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      type: Schema.Literals(["offer_transfer", "start_transfer"]),
      id: Schema.String,
      threadId: ThreadId,
    }),
  ),
);

type Offer = {
  readonly id: string;
  readonly threadId: ThreadId;
  readonly controller: AbortController;
  /** Whether this computer told the environment it can take the call. */
  ready: boolean;
};

export type VoiceTransferReceiverInput = {
  /** A fresh socket URL with its one-use ticket. */
  readonly url: () => Promise<string>;
  /** Opens the thread; resolves true once a call can start there. Never opens the microphone. */
  readonly prepare: (threadId: ThreadId, signal: AbortSignal) => Promise<boolean>;
  readonly ring: (signal: AbortSignal) => Promise<void>;
  readonly start: (threadId: ThreadId) => boolean;
  readonly onStartFailed: () => void;
  /** Calls `ping` every 10 seconds until the returned function runs. */
  readonly keepAlive?: (ping: () => void) => () => void;
};

function workerKeepAlive(ping: () => void) {
  const worker = new Worker(new URL("./voiceTransferPing.worker.ts", import.meta.url), {
    type: "module",
  });
  worker.addEventListener("message", ping);
  return () => worker.terminate();
}

/** Waits for calls the environment hands to this computer, until the returned function runs. */
export function startVoiceTransferReceiver({
  url,
  prepare,
  ring,
  start,
  onStartFailed,
  keepAlive = workerKeepAlive,
}: VoiceTransferReceiverInput): () => void {
  const lifetime = new AbortController();
  let closeSocket: (() => void) | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  // The phone has already let go once a transfer starts, so losing the socket does not cancel it.
  let starting = false;

  const retry = () => {
    if (lifetime.signal.aborted) return;
    retryTimer = setTimeout(() => void connect(), Math.min(MAX_RETRY_MS, 1_000 * 2 ** failures));
    failures += 1;
  };

  const takeCall = async (threadId: ThreadId) => {
    starting = true;
    const [prepared] = await Promise.all([
      prepare(threadId, lifetime.signal).catch(() => false),
      ring(lifetime.signal).catch(() => {}),
    ]);
    starting = false;
    if (lifetime.signal.aborted) return;
    if (!prepared || !start(threadId)) onStartFailed();
  };

  const connect = async () => {
    let socket: WebSocket;
    try {
      const address = new URL(await url());
      if (lifetime.signal.aborted) return;
      address.searchParams.set("mode", "voice-transfer");
      socket = new WebSocket(address.toString());
    } catch {
      retry();
      return;
    }

    let offer: Offer | null = null;
    let stopKeepAlive: (() => void) | undefined;
    let stableTimer: ReturnType<typeof setTimeout> | undefined;
    const dropOffer = () => {
      offer?.controller.abort();
      offer = null;
    };
    const send = (message: object) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    };
    const close = () => {
      if (closeSocket !== close) return;
      closeSocket = undefined;
      dropOffer();
      stopKeepAlive?.();
      clearTimeout(stableTimer);
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      socket.close();
      retry();
    };
    closeSocket = close;

    const answer = async (id: string, threadId: ThreadId) => {
      dropOffer();
      if (starting) {
        send({ type: "transfer_ready", id, ok: false });
        return;
      }
      const controller = new AbortController();
      const current: Offer = { id, threadId, controller, ready: false };
      offer = current;
      const expiry = setTimeout(() => {
        if (offer === current) dropOffer();
      }, OFFER_LIFETIME_MS);
      controller.signal.addEventListener("abort", () => clearTimeout(expiry), { once: true });
      const ok = await prepare(threadId, controller.signal).catch(() => false);
      if (offer !== current) return;
      current.ready = ok;
      send({ type: "transfer_ready", id, ok });
      if (!ok) dropOffer();
    };

    socket.onopen = () => {
      stopKeepAlive = keepAlive(() => send({ type: "ping" }));
      stableTimer = setTimeout(() => {
        failures = 0;
      }, STABLE_CONNECTION_MS);
    };
    socket.onclose = socket.onerror = close;
    socket.onmessage = ({ data }) => {
      const decoded = decodeMessage(data);
      if (decoded._tag === "None") return;
      const { type, id, threadId } = decoded.value;
      if (type === "offer_transfer") {
        void answer(id, threadId);
        return;
      }
      if (!offer?.ready || offer.id !== id || offer.threadId !== threadId) return;
      dropOffer();
      void takeCall(threadId);
    };
  };

  void connect();
  return () => {
    lifetime.abort();
    clearTimeout(retryTimer);
    closeSocket?.();
  };
}

/** Two short double rings. */
function ringWav() {
  const rate = 16_000;
  const samples = new Float32Array(rate * 1.4);
  for (const [at, frequency] of [
    [0, 659],
    [0.16, 880],
    [0.7, 659],
    [0.86, 880],
  ] as const) {
    for (let i = 0; i < rate * 0.5; i++) {
      const t = i / rate;
      const envelope = (1 - Math.exp(-200 * t)) * Math.exp(-9 * t) * (1 - t / 0.5);
      const index = Math.round(at * rate) + i;
      samples[index] =
        (samples[index] ?? 0) + 0.3 * envelope * Math.sin(2 * Math.PI * frequency * t);
    }
  }
  return encodeSpeechWav(samples);
}

/** Rings once. Resolves when the sound ends, cannot play, or is cancelled. */
export async function ringForTransfer(signal: AbortSignal) {
  const source = URL.createObjectURL(new Blob([ringWav()], { type: "audio/wav" }));
  const player = new Audio(source);
  await new Promise<void>((resolve) => {
    // An audio device that never starts must not hold the call.
    const limit = setTimeout(resolve, 2_500);
    const finish = () => {
      clearTimeout(limit);
      resolve();
    };
    player.addEventListener("ended", finish, { once: true });
    signal.addEventListener("abort", finish, { once: true });
    player.play().catch(finish);
  });
  player.pause();
  URL.revokeObjectURL(source);
}
