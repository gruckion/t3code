import type { SoundCue } from "./desktopSound.js";

/** Turn items that are not a tool at work. */
const NOT_TOOLS: ReadonlySet<string> = new Set([
  "notification",
  "user_message",
  "assistant_message",
  "reasoning",
  "proposed_plan",
  "todo_list",
  "user_input_request",
  "approval_request",
  "compaction",
]);

/** What the cues follow in the open thread. */
export interface ThreadMoment {
  readonly runId: string | null;
  readonly status: string | null;
  readonly toolCount: number;
  /** Finished compactions, as Desktop counts its `compactedAtReset`. */
  readonly compactCount: number;
  readonly isAsking: boolean;
}

/** The tool count and the finished compactions among the thread's turn items. */
export function workCounts(
  items: ReadonlyArray<{ readonly item: { readonly type: string; readonly status: string } }>,
): Pick<ThreadMoment, "toolCount" | "compactCount"> {
  return {
    toolCount: items.filter((entry) => !NOT_TOOLS.has(entry.item.type)).length,
    compactCount: items.filter(
      (entry) => entry.item.type === "compaction" && entry.item.status === "completed",
    ).length,
  };
}

/** Desktop's `Le`: the cues a change in the thread plays, in Desktop's order. */
export function threadCues(before: ThreadMoment, now: ThreadMoment): ReadonlyArray<SoundCue> {
  if (now.isAsking) return before.isAsking ? [] : ["ask"];
  const isSameRun = now.runId === before.runId;
  const cues: Array<SoundCue> = [];
  if (now.runId !== null && !isSameRun) cues.push("send");
  if (now.toolCount > before.toolCount && isSameRun) cues.push("tool");
  if (now.compactCount > before.compactCount) cues.push("compact");
  if (now.status !== before.status && isSameRun) {
    if (now.status === "completed") cues.push("done");
    if (now.status === "failed") cues.push("error");
  }
  return cues;
}
