import type { ThreadId } from "@t3tools/contracts/baseSchemas";

const RING_LIFETIME_MS = 30_000;

export type VoiceCallback = {
  readonly id: string;
  readonly threadId: ThreadId;
  readonly reason: string;
  readonly summary: string;
};

export type VoiceCallbackStatus =
  | "ringing"
  | "answered"
  | "connected"
  | "missed"
  | "failed"
  | "declined";

export type VoiceCallbackPrompt = {
  readonly id: string;
  readonly reason: string;
  readonly answer: () => void;
  readonly decline: () => void;
};

export type VoiceCallbackInput = {
  /** Hands the callback to a call that is already on in its thread. */
  readonly speak: (callback: VoiceCallback) => boolean;
  /** Whether this computer can take a call now without a permission prompt. */
  readonly available: () => Promise<boolean>;
  /** Shows the prompt, or closes it with null. */
  readonly show: (prompt: VoiceCallbackPrompt | null) => void;
  /** Rings until `signal` aborts. */
  readonly ring: (signal: AbortSignal) => Promise<void>;
  /** Opens the thread; resolves true once a call can start there. Never opens the microphone. */
  readonly prepare: (threadId: ThreadId, signal: AbortSignal) => Promise<boolean>;
  /** Starts the call. `ended` can also follow `connected`. */
  readonly start: (
    callback: VoiceCallback,
    events: { readonly connected: () => void; readonly ended: () => void },
  ) => boolean;
  readonly onStartFailed: () => void;
};

/** Rings for calls the user asked for, and opens the microphone only after they answer. */
export function createVoiceCallbacks(
  input: VoiceCallbackInput,
  report: (id: string, status: VoiceCallbackStatus) => void,
) {
  let current:
    | { readonly id: string; readonly controller: AbortController; answered: boolean }
    | undefined;

  const close = () => {
    current?.controller.abort();
    current = undefined;
  };

  return {
    get pending() {
      return current !== undefined;
    },
    async offer(callback: VoiceCallback, busy: boolean) {
      const { id, threadId } = callback;
      if (current?.id === id) return;
      if (input.speak(callback)) return report(id, "connected");
      if (busy || current) return report(id, "missed");
      const controller = new AbortController();
      const { signal } = controller;
      const call = { id, controller, answered: false };
      current = call;
      const available = await input.available().catch(() => false);
      if (current !== call) return;
      const finish = (status: VoiceCallbackStatus) => {
        if (current !== call) return;
        close();
        report(id, status);
      };
      if (!available) return finish("missed");

      const ringing = new AbortController();
      const limit = setTimeout(() => finish("missed"), RING_LIFETIME_MS);
      const stopRinging = () => {
        clearTimeout(limit);
        ringing.abort();
        input.show(null);
      };
      signal.addEventListener("abort", stopRinging, { once: true });
      const answer = async () => {
        if (current !== call || call.answered) return;
        call.answered = true;
        signal.removeEventListener("abort", stopRinging);
        stopRinging();
        report(id, "answered");
        const prepared = await input.prepare(threadId, signal).catch(() => false);
        if (current !== call) return;
        current = undefined;
        let settled = false;
        const settle = (status: VoiceCallbackStatus) => {
          if (settled) return;
          settled = true;
          report(id, status);
        };
        const started =
          prepared &&
          input.start(callback, {
            connected: () => settle("connected"),
            ended: () => settle("failed"),
          });
        if (started) return;
        settle("failed");
        input.onStartFailed();
      };
      input.show({
        id,
        reason: callback.reason,
        answer: () => void answer(),
        decline: () => {
          if (!call.answered) finish("declined");
        },
      });
      void input.ring(ringing.signal).catch(() => {});
      report(id, "ringing");
    },
    cancel(id: string) {
      if (current?.id === id) close();
    },
    /** The environment cannot hear an answer now. An answered call goes on. */
    disconnected() {
      if (!current?.answered) close();
    },
    dispose: close,
  };
}
