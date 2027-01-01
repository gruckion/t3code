import type { VoiceTimelineEntry } from "@t3tools/client-runtime/live-voice";
import { workEntryIconName } from "@t3tools/client-runtime/work-log/entry-icon";
import { resolveWorkEntryToolPresentation } from "@t3tools/client-runtime/work-log/presentation";
import { formatWholeSecondsDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { useGT, useMessages } from "gt-react";
import { ChevronRightIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";

import { cn } from "~/lib/utils";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import type { WorkLogEntry } from "../../session-logic";
import ChatMarkdown from "../ChatMarkdown";
import { ActivityShimmerOverlay } from "./TimelineRowParts";
import { failedToolIconClassName, ToolActivityIconView } from "./TimelineToolActivityIcon";
import { toolCallExpandedBodyClassName } from "./TimelineWorkEntryRow";
import { WorkDisclosure } from "./TimelineWorkGroupRows";
import { WorkLogButton, WorkLogDetails } from "./WorkLog";

type VoiceWork = Extract<VoiceTimelineEntry, { kind: "work" }>;
type VoiceTool = Extract<VoiceWork["items"][number], { kind: "tool" }>;
type ToggleInPlace = (header: HTMLElement, toggle: () => void) => void;

/** What the agent did between two spoken turns, folded under how long it took. */
export function VoiceWorkBlock({
  work,
  expanded,
  onToggle,
  toggleInPlace,
}: {
  work: VoiceWork;
  expanded: boolean;
  onToggle: () => void;
  toggleInPlace: ToggleInPlace;
}) {
  const gt = useGT();
  const m = useMessages();
  const block = useRef<HTMLDivElement>(null);
  const { running, durationMs } = work;
  const items = work.items;
  if (items.length === 0 && !running) return null;
  const label = running ? (
    <span ref={observeVisibleAnimation} className="relative block overflow-hidden">
      {gt`Working…`}
      <ActivityShimmerOverlay>{gt`Working…`}</ActivityShimmerOverlay>
    </span>
  ) : durationMs === null ? (
    gt`Worked`
  ) : (
    gt`Worked for ${{ duration: formatWholeSecondsDuration(durationMs, m) }}`
  );
  return (
    <div ref={block} className="min-w-0 shrink-0">
      <div className="-ms-1 flex">
        <WorkDisclosure
          label={label}
          expanded={expanded}
          agents={undefined}
          onToggle={() => {
            if (block.current) toggleInPlace(block.current, onToggle);
          }}
        />
      </div>
      {expanded && items.length > 0 ? (
        <div className="ms-1 mt-1 flex min-w-0 flex-col gap-1 border-s border-border ps-3">
          {items.map((item) =>
            item.kind === "tool" ? (
              <VoiceToolRow
                key={`${item.kind}:${item.id}`}
                item={item}
                running={running && item.status === "running"}
                toggleInPlace={toggleInPlace}
              />
            ) : (
              <ChatMarkdown
                key={`${item.kind}:${item.id}`}
                text={item.text}
                cwd={undefined}
                className={cn("text-sm", item.kind === "request" && "text-muted-foreground")}
              />
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}

function VoiceToolRow({
  item,
  running,
  toggleInPlace,
}: {
  item: VoiceTool;
  running: boolean;
  toggleInPlace: ToggleInPlace;
}) {
  const gt = useGT();
  const m = useMessages();
  const [expanded, setExpanded] = useState(false);
  const failed = item.status === "failed" || item.status === "interrupted";
  const entry: WorkLogEntry = {
    id: item.id,
    createdAt: "",
    label: item.text,
    toolTitle: item.text,
    tone: "tool",
    itemType: "dynamic_tool",
    toolLifecycleStatus: running ? "inProgress" : failed ? "failed" : "completed",
  };
  const label = resolveWorkEntryToolPresentation(entry, undefined, m)?.displayName ?? m(item.label);
  const detail = item.detail?.trim();
  return (
    <div className="min-w-0">
      <WorkLogButton
        aria-label={failed ? gt`${{ label }}, tool call failed` : label}
        aria-expanded={detail ? expanded : undefined}
        aria-busy={running || undefined}
        disabled={!detail}
        onClick={(event) =>
          toggleInPlace(event.currentTarget, () => setExpanded((current) => !current))
        }
        icon={
          <ToolActivityIconView
            icon={undefined}
            fallbackName={workEntryIconName(entry)}
            className={cn(
              "size-4 shrink-0 stroke-2",
              failed ? failedToolIconClassName : "text-icon-muted",
            )}
            muted
          />
        }
        label={label}
        trailing={
          <>
            {failed ? (
              <XIcon aria-hidden className={cn("size-3 shrink-0", failedToolIconClassName)} />
            ) : null}
            {detail ? (
              <ChevronRightIcon
                aria-hidden
                className={cn("size-3 shrink-0 text-icon-muted", expanded && "rotate-90")}
              />
            ) : null}
          </>
        }
      />
      {expanded && detail ? (
        <WorkLogDetails>
          <pre className={toolCallExpandedBodyClassName}>{detail}</pre>
        </WorkLogDetails>
      ) : null}
    </div>
  );
}
