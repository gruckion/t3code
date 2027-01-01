import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { encodeSpeechWav } from "@t3tools/shared/speech";
import * as Schema from "effect/Schema";

import {
  createVoiceCallbacks,
  type VoiceCallbackInput,
  type VoiceCallbackStatus,
} from "./voiceCallback";

const OFFER_LIFETIME_MS = 10_000;
const STABLE_CONNECTION_MS = 10_000;
const MAX_RETRY_MS = 30_000;

const decodeMessage = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Union([
      Schema.Struct({
        type: Schema.Literals(["offer_transfer", "start_transfer"]),
        id: Schema.String,
        threadId: ThreadId,
      }),
      Schema.Struct({
        type: Schema.Literal("offer_callback"),
        id: Schema.String,
        threadId: ThreadId,
        reason: Schema.String,
        summary: Schema.String,
      }),
      Schema.Struct({ type: Schema.Literal("cancel_callback"), id: Schema.String }),
    ]),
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
  readonly callback: Omit<VoiceCallbackInput, "prepare" | "onStartFailed">;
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
  callback,
  keepAlive = workerKeepAlive,
}: VoiceTransferReceiverInput): () => void {
  const lifetime = new AbortController();
  let closeSocket: (() => void) | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  // The phone has already let go once a transfer starts, so losing the socket does not cancel it.
  let starting = false;
  let sendStatus: ((id: string, status: VoiceCallbackStatus) => void) | undefined;
  const callbacks = createVoiceCallbacks({ ...callback, prepare, onStartFailed }, (id, status) =>
    sendStatus?.(id, status),
  );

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
      sendStatus = undefined;
      dropOffer();
      callbacks.disconnected();
      stopKeepAlive?.();
      clearTimeout(stableTimer);
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      socket.close();
      retry();
    };
    closeSocket = close;
    sendStatus = (id, status) => send({ type: "callback_status", id, status });

    const answer = async (id: string, threadId: ThreadId) => {
      dropOffer();
      if (starting || callbacks.pending) {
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
      const message = decoded.value;
      if (message.type === "offer_callback") {
        const { id, threadId, reason, summary } = message;
        void callbacks.offer({ id, threadId, reason, summary }, starting || offer !== null);
        return;
      }
      if (message.type === "cancel_callback") {
        callbacks.cancel(message.id);
        return;
      }
      const { type, id, threadId } = message;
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
    callbacks.dispose();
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

/** Repeats the ring until `signal` aborts. */
export async function ringForCallback(signal: AbortSignal) {
  while (!signal.aborted) {
    await ringForTransfer(signal);
    await new Promise<void>((resolve) => {
      if (signal.aborted) return resolve();
      const pause = setTimeout(resolve, 1_200);
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(pause);
          resolve();
        },
        { once: true },
      );
    });
  }
}
