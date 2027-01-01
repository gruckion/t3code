// oxlint-disable effecttsgo/global-timers -- The history socket owns its response deadline in web and React Native.
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { MessageId } from "@t3tools/contracts/baseSchemas";

import { parseScopedThreadKey } from "../environment/scoped.ts";
import type { VoiceActivity } from "./session.ts";

const VoiceTurn = Schema.Struct({
  role: Schema.Literals(["user", "assistant"]),
  text: Schema.String,
  id: Schema.optionalKey(Schema.String),
  createdAt: Schema.optionalKey(Schema.String),
  interrupted: Schema.optionalKey(Schema.Boolean),
});
const SavedActivity = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    kind: Schema.Literals(["request", "tool", "response"]),
    text: Schema.String,
    status: Schema.optionalKey(Schema.String),
    detail: Schema.optionalKey(Schema.String),
    groupId: Schema.optionalKey(Schema.String),
    afterMessageId: Schema.optionalKey(Schema.NullOr(Schema.String)),
    createdAt: Schema.optionalKey(Schema.String),
    completedAt: Schema.optionalKey(Schema.String),
  }),
);
export const decodeVoiceActivity = Schema.decodeUnknownOption(SavedActivity);
const decodeHistory = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      type: Schema.Literal("history"),
      protocol: Schema.Literal(2),
      items: Schema.Array(VoiceTurn),
      activity: Schema.optionalKey(SavedActivity),
    }),
  ),
);

export type VoiceMessage = {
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
const activities = new Map<string, readonly VoiceActivity[]>();
const noActivity: readonly VoiceActivity[] = [];
const listeners = new Set<() => void>();

/** Notifies for both spoken messages and voice work. */
export function subscribeVoiceMessages(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function voiceMessages(threadKey: string) {
  return histories.get(threadKey) ?? empty;
}

/** Work from every call the client knows about, kept after hang-up and while offline. */
export function voiceActivity(threadKey: string) {
  return activities.get(threadKey) ?? noActivity;
}

const activityKey = (item: VoiceActivity) => item.kind + ":" + item.id;

function publishActivity(threadKey: string, items: readonly VoiceActivity[]) {
  activities.delete(threadKey);
  activities.set(threadKey, items.slice(-200));
  if (activities.size > 32) activities.delete(activities.keys().next().value!);
  for (const listener of listeners) listener();
}

/**
 * The host marks unfinished work as interrupted, even while this client's call still runs it.
 * So unfinished cached work wins, and the saved copy wins once that work has ended here.
 */
export function restoreActivity(threadKey: string, saved: readonly VoiceActivity[]) {
  if (!saved.length) return;
  const merged = new Map(
    voiceActivity(threadKey).map((item) => [activityKey(item), { item, at: item.createdAt ?? "" }]),
  );
  for (const item of saved) {
    const key = activityKey(item);
    const cached = merged.get(key)?.item;
    merged.set(key, {
      item: cached && !cached.completedAt ? cached : { ...cached, ...item },
      // Order by the host's clock where it has one, so a job's request stays ahead of its tools.
      at: item.createdAt ?? cached?.createdAt ?? "",
    });
  }
  publishActivity(
    threadKey,
    Array.from(merged.values())
      .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
      .map(({ item }) => item),
  );
}

// Voice can join two speech segments at a period. Require prose on both sides
// so dotted paths, links and code tokens keep their original spelling.
function transcriptText(role: VoiceMessage["role"], text: string) {
  return role === "assistant"
    ? text.replace(
        /(^|\s)(\p{Ll}{2,}\.)(?=(?:\p{Lu}\p{Ll}+|I)(?:['’]\p{Ll}+)?\s+\p{Ll})/gu,
        "$1$2\n",
      )
    : text;
}

const pendingHistory = new Map<string, () => void>();

/** Read saved turns without opening a live session. Offline and older hosts leave the cache intact. */
export function fetchVoiceTranscript(
  threadKey: string,
  url: (signal: AbortSignal) => Promise<string>,
) {
  const ref = parseScopedThreadKey(threadKey);
  const cached = voiceMessages(threadKey);
  if (!ref || cached.some((message) => message.streaming)) return;

  const transcript = createVoiceTranscript(threadKey);
  const controller = new AbortController();
  const { signal } = controller;
  let socket: WebSocket | undefined;
  const timer = setTimeout(finish, 10_000);
  function finish() {
    if (signal.aborted) return;
    pendingHistory.delete(threadKey);
    clearTimeout(timer);
    controller.abort();
    socket?.close();
  }
  pendingHistory.set(threadKey, finish);

  async function connect(threadId: string) {
    const endpoint = new URL(await url(signal));
    if (signal.aborted) return;
    endpoint.searchParams.set("mode", "voice-history");
    endpoint.searchParams.set("threadId", threadId);
    socket = new WebSocket(endpoint.toString());
    socket.onerror = socket.onclose = finish;
    socket.onmessage = ({ data }) => {
      if (signal.aborted) return;
      finish();
      const history = decodeHistory(data);
      if (Option.isNone(history)) return;
      const { items, activity } = history.value;
      if (activity) restoreActivity(threadKey, activity);
      if (voiceMessages(threadKey) === cached && items.length >= cached.length) {
        transcript.restore(items);
      }
    };
  }
  void connect(ref.threadId).catch(finish);
}

export function createVoiceTranscript(threadKey: string) {
  // A new call owns the transcript even before its first turn arrives.
  pendingHistory.get(threadKey)?.();
  // Whitespace-only deltas can separate words or paragraphs once more speech arrives.
  const pendingText = new WeakMap<VoiceMessage, string>();
  // Muted turns can finish after output resumes, even if no words reached the transcript.
  const suppressed = new Set<MessageId>();
  function suppress(id: MessageId) {
    suppressed.add(id);
    if (suppressed.size > 200) suppressed.delete(suppressed.values().next().value!);
  }
  function publish(messages: readonly VoiceMessage[]) {
    histories.delete(threadKey);
    histories.set(threadKey, messages.slice(-200));
    if (histories.size > 32) histories.delete(histories.keys().next().value!);
    for (const listener of listeners) listener();
  }
  return {
    restore(items: readonly (typeof VoiceTurn.Type)[]) {
      const now = DateTime.formatIso(DateTime.nowUnsafe());
      publish(
        items.map(({ role, text, id, createdAt, interrupted }, index) => ({
          role,
          text: transcriptText(role, text.trim()),
          id: MessageId.make(id || "voice:history:" + index),
          ...(interrupted ? { interrupted: true } : {}),
          runId: null,
          createdAt: createdAt ?? now,
          updatedAt: createdAt ?? now,
          streaming: false,
        })),
      );
    },
    /** Adds or updates this call's own work. */
    recordActivity(items: readonly VoiceActivity[]) {
      const merged = new Map(voiceActivity(threadKey).map((item) => [activityKey(item), item]));
      for (const item of items) {
        const key = activityKey(item);
        merged.set(key, { ...merged.get(key), ...item });
      }
      publishActivity(threadKey, Array.from(merged.values()));
    },
    receive(event: unknown, silent = false) {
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
      if (suppressed.has(id)) return;
      const messages = voiceMessages(threadKey);
      const previous = messages.find((m) => m.id === id);
      if (previous && (!previous.streaming || event.type === "turn.created")) return;
      const role = previous?.role ?? (turn && "role" in turn ? turn.role : null);
      if (role !== "user" && role !== "assistant") return;
      if (silent && role === "assistant") {
        suppress(id);
        return;
      }
      // V3 also emits *_transcript.added for each fragment. Use only the turn stream,
      // including its initial words and authoritative final transcription.
      const interrupted =
        turn &&
        (("interrupted" in turn && turn.interrupted === true) ||
          ("status" in turn && (turn.status === "interrupted" || turn.status === "cancelled")));
      let text = previous ? (pendingText.get(previous) ?? previous.text) : "";
      if (delta && "delta" in event && typeof event.delta === "string") {
        text += event.delta;
      } else if (turn && "transcript" in turn && typeof turn.transcript === "string") {
        if (!interrupted || turn.transcript.trim()) text = turn.transcript;
      }
      text = text.trimStart();
      const speech = transcriptText(role, text.trimEnd());
      if (done && !speech) {
        suppress(id);
        if (previous) publish(messages.filter((message) => message !== previous));
        return;
      }
      const now = DateTime.formatIso(DateTime.nowUnsafe());
      const next: VoiceMessage = {
        id,
        role,
        text: speech,
        runId: null,
        createdAt: previous?.createdAt ?? now,
        updatedAt: now,
        streaming: !done,
        ...(interrupted ? { interrupted: true } : {}),
      };
      if (!done && text !== speech) pendingText.set(next, text);
      publish(previous ? messages.map((m) => (m === previous ? next : m)) : [...messages, next]);
      return done ? next : undefined;
    },
    finish(role?: "assistant") {
      const messages = voiceMessages(threadKey);
      const partial: VoiceMessage[] = [];
      const keep = messages.flatMap((message) => {
        if (!message.streaming || (role && message.role !== role)) return message;
        if (role) suppress(message.id);
        if (!message.text) return [];
        const final = { ...message, streaming: false, interrupted: true };
        partial.push(final);
        return final;
      });
      if (partial.length || keep.length !== messages.length) publish(keep);
      return partial;
    },
  };
}
