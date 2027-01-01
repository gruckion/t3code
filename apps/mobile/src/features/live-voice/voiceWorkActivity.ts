import type { VoiceTimelineEntry } from "@t3tools/client-runtime/live-voice";
import {
  buildThreadFeed,
  type ThreadFeedActivity,
} from "@t3tools/client-runtime/work-log/thread-feed";
import { resolveWorkEntryToolPresentation } from "@t3tools/client-runtime/work-log/presentation";
import { ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import type { M } from "gt-react-native";

// Never the owning thread's id: these rows must not look anything up in that conversation.
const VOICE_WORK_THREAD = ThreadId.make("voice-work");

export type VoiceTool = Extract<
  Extract<VoiceTimelineEntry, { kind: "work" }>["items"][number],
  { kind: "tool" }
>;

/** A voice tool call as a normal work-log row. Its name, status and safe result are all it has. */
export function voiceWorkActivity(
  item: VoiceTool,
  resolve: M,
  locale: string,
): ThreadFeedActivity | null {
  const id = TurnItemId.make(`voice-work:tool:${item.id}`);
  const [group] = buildThreadFeed(
    [
      {
        position: 0,
        visibility: "synthetic",
        sourceThreadId: VOICE_WORK_THREAD,
        sourceItemId: id,
        item: {
          id,
          type: "dynamic_tool",
          threadId: VOICE_WORK_THREAD,
          ordinal: 0,
          toolName: item.text,
          input: null,
          status:
            item.status === "interrupted"
              ? "interrupted"
              : item.status === "running" || item.status === "failed"
                ? item.status
                : "completed",
          title: resolve(item.label),
          runId: null,
          nodeId: null,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          startedAt: null,
          completedAt: null,
          updatedAt: DateTime.makeUnsafe(0),
        },
      },
    ],
    { resolve, locale },
  );
  const activity = group?.type === "activity-group" ? group.activities[0] : undefined;
  if (activity?.projectedItem.item.type !== "dynamic_tool") return null;
  const label =
    resolveWorkEntryToolPresentation(activity.workEntry, undefined, resolve)?.displayName ??
    resolve(item.label);
  const detail = item.detail?.trim() || null;
  return {
    ...activity,
    // An empty time keeps the row from animating in again each time its block opens.
    createdAt: "",
    live: item.status === "running",
    canExpand: detail !== null,
    fetchesDetail: false,
    // The row prints a tool's input when it expands, so the result goes there.
    projectedItem: {
      ...activity.projectedItem,
      item: { ...activity.projectedItem.item, input: detail },
    },
    getCopyText: () => (detail === null ? label : `${label}\n${detail}`),
    getFullDetail: () => detail,
  };
}
