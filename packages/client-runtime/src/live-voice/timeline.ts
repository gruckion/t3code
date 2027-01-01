import type { VoiceActivity } from "./session.ts";
import type { VoiceMessage } from "./transcript.ts";

export type VoiceTimelineEntry =
  | { kind: "message"; id: string; message: VoiceMessage }
  | {
      kind: "work";
      id: string;
      items: readonly VoiceActivity[];
      running: boolean;
      durationMs: number | null;
    };

const spoken = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Keep each job at its first event. A late tool result must not move the block below a newer question. */
export function buildVoiceTimeline(
  messages: readonly VoiceMessage[],
  activity: readonly VoiceActivity[] = [],
  investigating = false,
): VoiceTimelineEntry[] {
  const rows: VoiceTimelineEntry[] = messages.map((message) => ({
    kind: "message",
    id: message.id,
    message,
  }));
  if (!activity.length) return rows;
  const spokenRequests = new Set(
    messages.filter((message) => message.role === "user").map((message) => spoken(message.text)),
  );
  const groups = new Map<string, VoiceActivity[]>();
  let key: string | undefined;
  for (const item of activity) {
    key = item.groupId ?? (item.kind === "request" ? item.id : (key ?? item.id));
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  for (const [id, items] of groups) {
    const first = items[0];
    if (!first) continue;
    const start = Date.parse(first.createdAt ?? "");
    const end = Date.parse(first.completedAt ?? "");
    const running =
      !first.completedAt && investigating && (first.groupId !== undefined || id === key);
    const anchor = first.afterMessageId;
    const position =
      anchor === null
        ? 0
        : rows.findIndex((row) => row.kind === "message" && row.id === anchor) + 1;
    let insertAt = position;
    if (!position && anchor !== null) {
      insertAt = rows.findIndex(
        (row) => row.kind === "message" && Date.parse(row.message.createdAt) > start,
      );
      if (insertAt === -1) insertAt = rows.length;
    }
    while (rows[insertAt]?.kind === "work") insertAt++;
    rows.splice(insertAt, 0, {
      kind: "work",
      id: "work:" + id,
      items: items.filter(
        (item) => item.kind !== "request" || !spokenRequests.has(spoken(item.text)),
      ),
      running,
      durationMs: !running && end >= start ? end - start : null,
    });
  }
  return rows;
}
