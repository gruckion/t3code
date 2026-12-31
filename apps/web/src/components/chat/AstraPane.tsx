import type { LiveVoiceSnapshot } from "@t3tools/client-runtime/live-voice";
import { MessageId } from "@t3tools/contracts/baseSchemas";
import { T } from "gt-react";

import type { TimelineEntry } from "../../session-logic";
import { useLiveVoiceSnapshot } from "../../speech/liveVoice";
import { ReadOnlyTimeline } from "./ReadOnlyThreadTimeline";

type DelegateActivity = NonNullable<LiveVoiceSnapshot["delegateActivity"]>[number];

// The call reports no times. The timeline shows none for an empty one.
const NO_TIME = "";
const NO_RUNS: ReadonlyArray<never> = [];
const ignore = () => {};

function timelineEntry(item: DelegateActivity): TimelineEntry {
  const id = `${item.kind}:${item.id}`;
  if (item.kind === "tool") {
    return {
      id,
      kind: "work",
      createdAt: NO_TIME,
      entry: {
        id,
        createdAt: NO_TIME,
        label: item.text,
        toolTitle: item.text,
        tone: "tool",
        itemType: "dynamic_tool",
        toolLifecycleStatus:
          item.status === "running"
            ? "inProgress"
            : item.status === "failed"
              ? "failed"
              : "completed",
      },
    };
  }
  return {
    id,
    kind: "message",
    createdAt: NO_TIME,
    message: {
      id: MessageId.make(id),
      role: item.kind === "request" ? "user" : "assistant",
      text: item.text,
      runId: null,
      streaming: false,
      createdAt: NO_TIME,
      updatedAt: NO_TIME,
    },
  };
}

/** The voice delegate's conversation, shown as a thread. It stays out of the thread it runs beside. */
export function AstraPane({ threadKey }: { threadKey: string }) {
  return <AstraTimeline threadKey={threadKey} snapshot={useLiveVoiceSnapshot(threadKey)} />;
}

export function AstraTimeline({
  threadKey,
  snapshot: { delegateActivity = [], investigating, state },
}: {
  threadKey: string;
  snapshot: LiveVoiceSnapshot;
}) {
  const working = investigating === true && state !== "off";
  if (delegateActivity.length === 0 && !working) {
    return (
      <div className="grid size-full place-items-center text-sm text-muted-foreground">
        <T>No activity yet.</T>
      </div>
    );
  }
  return (
    <div
      data-chat-canvas
      className="flex h-full min-h-0 flex-col [--chat-lane-inset-end:0px] [--chat-lane-inset-start:0px] [--chat-timeline-gutter:0px]"
    >
      <ReadOnlyTimeline
        threadKey={`astra-${encodeURIComponent(threadKey)}`}
        timelineEntries={delegateActivity.map(timelineEntry)}
        isWorking={working}
        runlessWorkActive={working}
        latestRun={null}
        runningRunId={null}
        runs={NO_RUNS}
        onImageExpand={ignore}
      />
    </div>
  );
}
