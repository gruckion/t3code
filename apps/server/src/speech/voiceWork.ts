import * as DateTime from "effect/DateTime";
import { recentActivity, type VoiceActivity, type voiceHistory } from "./voiceHistory.ts";
import type { makeVoiceThread, VoiceAnswer } from "./voiceThread.ts";

type History = Pick<ReturnType<typeof voiceHistory>, "recordActivity" | "restoreActivity">;
const responseId = (messageId: string) => "reply:" + messageId;
const response = (answer: VoiceAnswer, groupId: string): VoiceActivity => ({
  kind: "response",
  id: responseId(answer.messageId),
  groupId,
  text: answer.text.slice(0, 6000),
});

// A main-thread answer can arrive after the voice socket closed. Resolve only real handoff
// receipts, using the same thread projection as the live reader. Never resubmit or speak here.
export async function restoreVoiceWork(
  history: Pick<History, "restoreActivity">,
  source?: Pick<ReturnType<typeof makeVoiceThread>, "answers">,
) {
  const rows = history.restoreActivity();
  if (!source) return rows;
  const ids = new Set(rows.map((row) => row.id));
  const sent = new Map<string, VoiceActivity>();
  for (const row of rows) {
    if (row.messageId && !ids.has(responseId(row.messageId))) sent.set(row.messageId, row);
  }
  if (!sent.size) return rows;
  const answers = await source.answers([...sent.keys()]);
  for (const answer of answers) {
    const row = sent.get(answer.messageId);
    if (row)
      rows.push({
        ...response(answer, row.groupId ?? row.id),
        ...(row.completedAt && { createdAt: row.completedAt, completedAt: row.completedAt }),
      });
  }
  return recentActivity(rows);
}

/** Keep only the UI projection. Provider arguments, reasoning and raw results stay out of history. */
export function voiceWork(history: History | undefined, emit: (event: object) => void) {
  const groups = new Map<string, string>();
  // Key by delegation, never by the latest utterance. A later command may belong to another turn.
  const requests = new Map<string, boolean>();
  const open = new Set<string>();
  const sent = new Map<string, string>();
  const groupFor = (turn: string) => groups.get(turn) ?? turn;
  return {
    start(turn: string, handoff?: string) {
      if (handoff) groups.set(turn, handoff);
    },
    finish(turn: string) {
      const own = groupFor(turn);
      groups.delete(turn);
      requests.delete(own);
      open.delete(own);
      // A request made during a turn can join it and never get a turn, so it ends with this one.
      // If it gets its own turn after all, that turn's finish saves the later time.
      const running = new Set(groups.values());
      const joined = Array.from(open).filter((id) => !running.has(id));
      const completedAt = DateTime.formatIso(DateTime.nowUnsafe());
      for (const id of [own, ...joined]) {
        open.delete(id);
        history?.recordActivity({ kind: "request", id, groupId: id, completedAt });
      }
    },
    request(id: string, text: string, afterMessageId: unknown, createdAt: unknown) {
      if (!id || id.length > 160 || !text.trim() || text.length > 6000 || requests.has(id)) return;
      // Preserve the explicit second sentence even when the assistant drops the tool flag.
      requests.set(
        id,
        /(?:^|[.!?]\s+)(?:please )?(?:report|relay|send) (?:that|this|it) to (?:the )?main thread[,.]? (?:and )?then (?:hang up|end (?:this|the) call)[.!]?$/i.test(
          text.trim(),
        ),
      );
      if (requests.size > 200) requests.delete(requests.keys().next().value!);
      open.add(id);
      if (open.size > 200) open.delete(open.values().next().value!);
      history?.recordActivity({
        kind: "request",
        id,
        groupId: id,
        text,
        ...(afterMessageId === null || typeof afterMessageId === "string"
          ? { afterMessageId }
          : {}),
        ...(typeof createdAt === "string" && Number.isFinite(Date.parse(createdAt))
          ? { createdAt }
          : {}),
      });
    },
    endAfterRelay(turn: string) {
      return requests.get(groupFor(turn)) === true;
    },
    visible(item: VoiceActivity & { type: "delegate" }) {
      emit(item);
      if (item.groupId) history?.recordActivity({ ...item, groupId: groupFor(item.groupId) });
    },
    handedOff(turn: string, messageId: string, text: string) {
      const groupId = groupFor(turn);
      sent.set(messageId, groupId);
      if (sent.size > 200) sent.delete(sent.keys().next().value!);
      const request = { kind: "request", id: groupId, groupId, messageId } as const;
      if (requests.has(groupId)) history?.recordActivity(request);
      else {
        // Older clients do not forward the WebRTC request. The outgoing user message
        // is still available here, before any callback instructions were added.
        history?.recordActivity({ ...request, text });
      }
    },
    answered(answer: VoiceAnswer) {
      const groupId = sent.get(answer.messageId);
      if (!groupId) return;
      sent.delete(answer.messageId);
      const item = response(answer, groupId);
      history?.recordActivity(item);
      emit({ type: "delegate", ...item });
    },
  };
}
