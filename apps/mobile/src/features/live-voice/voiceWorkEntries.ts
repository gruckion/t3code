import type { LiveVoiceSnapshot } from "@t3tools/client-runtime/live-voice";
import {
  buildThreadFeed,
  type ThreadFeedEntry,
} from "@t3tools/client-runtime/work-log/thread-feed";
import { MessageId, type ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import type { M } from "gt-react-native";

// Voice reports no timestamps. An empty time leaves the feed's message footers undated.
const NO_TIME = "";

type Activity = NonNullable<LiveVoiceSnapshot["delegateActivity"]>[number];

// The session replaces only the changed activity. Keep every other row stable for LegendList.
export function createVoiceWorkEntries(threadId: ThreadId, resolve: M, locale: string) {
  const cache = new WeakMap<Activity, ThreadFeedEntry>();
  return (items: LiveVoiceSnapshot["delegateActivity"]) =>
    (items ?? []).flatMap<ThreadFeedEntry>((item, position) => {
      const cached = cache.get(item);
      if (cached) return cached;
      const entry = voiceWorkEntry(item, position, threadId, resolve, locale);
      if (!entry) return [];
      cache.set(item, entry);
      return entry;
    });
}

function voiceWorkEntry(
  item: Activity,
  position: number,
  threadId: ThreadId,
  resolve: M,
  locale: string,
): ThreadFeedEntry | null {
  const id = `voice-work:${item.kind}:${item.id}`;
  if (item.kind !== "tool") {
    return {
      type: "message",
      id,
      createdAt: NO_TIME,
      message: {
        id: MessageId.make(id),
        role: item.kind === "request" ? "user" : "assistant",
        text: item.text,
        attachments: [],
        streaming: false,
        runId: null,
        visibility: "synthetic",
        sourceThreadId: threadId,
        createdAt: NO_TIME,
        updatedAt: NO_TIME,
      },
    };
  }
  const sourceItemId = TurnItemId.make(id);
  const [group] = buildThreadFeed(
    [
      {
        position,
        visibility: "synthetic",
        sourceThreadId: threadId,
        sourceItemId,
        item: {
          id: sourceItemId,
          type: "dynamic_tool",
          threadId,
          ordinal: position,
          toolName: item.text,
          input: null,
          status: item.status === "running" || item.status === "failed" ? item.status : "completed",
          title: null,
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
  if (group?.type !== "activity-group") return null;
  // Only a tool name and status are public. Keep the row visible and copy just the
  // name, never the synthetic projection or a lookup in the owning conversation.
  return {
    ...group,
    createdAt: NO_TIME,
    activities: group.activities.map((activity) => ({
      ...activity,
      createdAt: NO_TIME,
      prominent: true,
      live: item.status === "running",
      canExpand: false,
      fetchesDetail: false,
      getCopyText: () => item.text,
      getFullDetail: () => null,
    })),
  };
}
