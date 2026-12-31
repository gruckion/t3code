import * as DateTime from "effect/DateTime";
import { MessageId } from "@t3tools/contracts/baseSchemas";

type VoiceMessage = {
  readonly id: MessageId;
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly runId: null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly streaming: boolean;
  readonly interrupted?: boolean;
};

// Spoken history stays separate from the coding timeline. Only send_to_agent can start a coding turn.
const histories = new Map<string, readonly VoiceMessage[]>();
const empty: readonly VoiceMessage[] = [];
const listeners = new Set<() => void>();

export function subscribeVoiceMessages(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function voiceMessages(threadKey: string) {
  return histories.get(threadKey) ?? empty;
}

export function createVoiceTranscript(threadKey: string) {
  function publish(messages: readonly VoiceMessage[]) {
    histories.delete(threadKey);
    histories.set(threadKey, messages.slice(-200));
    if (histories.size > 32) histories.delete(histories.keys().next().value!);
    for (const listener of listeners) listener();
  }
  return {
    restore(
      items: readonly {
        role: "user" | "assistant";
        text: string;
        id?: string;
        createdAt?: string;
        interrupted?: boolean;
      }[],
    ) {
      const now = DateTime.formatIso(DateTime.nowUnsafe());
      publish(
        items.map(({ role, text, id, createdAt, interrupted }, index) => ({
          role,
          text,
          id: MessageId.make(id || "voice:history:" + index),
          ...(interrupted ? { interrupted: true } : {}),
          runId: null,
          createdAt: createdAt ?? now,
          updatedAt: createdAt ?? now,
          streaming: false,
        })),
      );
    },
    receive(event: unknown) {
      if (!event || typeof event !== "object" || !("type" in event)) return;
      const delta = event.type === "turn.delta";
      const done = event.type === "turn.done";
      if (!delta && !done && event.type !== "turn.created") return;
      const turn =
        "turn" in event && event.turn && typeof event.turn === "object" ? event.turn : null;
      const key =
        delta && "turn_id" in event ? event.turn_id : turn && "id" in turn ? turn.id : null;
      if (typeof key !== "string" || !key) return;
      const id = MessageId.make("voice:" + key);
      const messages = voiceMessages(threadKey);
      const previous = messages.find((m) => m.id === id);
      if (previous && (!previous.streaming || event.type === "turn.created")) return;
      const role = previous?.role ?? (turn && "role" in turn ? turn.role : null);
      if (role !== "user" && role !== "assistant") return;
      // V3 also emits *_transcript.added for each fragment. Use only the turn stream,
      // including its initial words and authoritative final transcription.
      const text =
        delta && "delta" in event && typeof event.delta === "string"
          ? (previous?.text ?? "") + event.delta
          : turn && "transcript" in turn && typeof turn.transcript === "string"
            ? turn.transcript
            : (previous?.text ?? "");
      const now = DateTime.formatIso(DateTime.nowUnsafe());
      const next: VoiceMessage = {
        id,
        role,
        text: text.trimStart(),
        runId: null,
        createdAt: previous?.createdAt ?? now,
        updatedAt: now,
        streaming: !done,
        ...(turn &&
        (("interrupted" in turn && turn.interrupted === true) ||
          ("status" in turn && (turn.status === "interrupted" || turn.status === "cancelled")))
          ? { interrupted: true }
          : {}),
      };
      publish(previous ? messages.map((m) => (m === previous ? next : m)) : [...messages, next]);
      return done && next.text.trim() ? next : undefined;
    },
    finish() {
      const messages = voiceMessages(threadKey);
      const partial = messages.filter((m) => m.streaming && m.text.trim());
      if (messages.some((m) => m.streaming)) {
        publish(
          messages
            .filter((m) => !m.streaming || m.text.trim())
            .map((m) => (m.streaming ? { ...m, streaming: false, interrupted: true } : m)),
        );
      }
      return partial.map((m) => ({ ...m, streaming: false, interrupted: true }));
    },
  };
}
