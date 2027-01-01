import { resolveT3McpToolPresentation } from "@t3tools/shared/t3McpToolPresentation";
import { msg } from "gt-i18n";

import type { VoiceActivity } from "./session.ts";
import type { VoiceMessage } from "./transcript.ts";

/** `text` stays the tool's key, which icons and T3 tool copy resolve from. Render `label` through GT. */
type VoiceWorkItem =
  | (VoiceActivity & { readonly kind: "request" | "response" })
  | (VoiceActivity & { readonly kind: "tool"; readonly label: string });

export type VoiceTimelineEntry =
  | { kind: "message"; id: string; message: VoiceMessage }
  | {
      kind: "work";
      id: string;
      items: readonly VoiceWorkItem[];
      running: boolean;
      durationMs: number | null;
    };

const TOOL_LABELS = new Map([
  ["current_thread", msg("Current thread")],
  ["send_to_agent", msg("Send message")],
  ["web_search", msg("Web search")],
]);

function toolLabel(key: string): string {
  const known = TOOL_LABELS.get(key) ?? resolveT3McpToolPresentation(key)?.displayName;
  if (known) return known;
  const words = key
    .replace(/^mcp__.+?__/i, "")
    .replace(/^.*[./:](?=[^./:]*[\p{L}\p{N}])/u, "")
    .replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, "$1 $2")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : msg("Tool call");
}

// Transcript updates rebuild the timeline, so an unchanged activity keeps its row's identity.
const workItems = new WeakMap<VoiceActivity, VoiceWorkItem>();

function workItem(item: VoiceActivity): VoiceWorkItem {
  const cached = workItems.get(item);
  if (cached) return cached;
  const row: VoiceWorkItem =
    item.kind === "tool"
      ? { ...item, kind: item.kind, label: toolLabel(item.text) }
      : { ...item, kind: item.kind };
  workItems.set(item, row);
  return row;
}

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
      items: items.map(workItem),
      running,
      durationMs: !running && end >= start ? end - start : null,
    });
  }
  return rows;
}
