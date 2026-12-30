import { useAtomValue } from "@effect/atom-react";
import {
  activityHeatmapLevel,
  buildActivityHeatmap,
  startOfLocalDay,
} from "@t3tools/client-runtime/thread-list-view";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { withVisibleArchivedThreads } from "@t3tools/client-runtime/state/thread-list";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Atom from "effect/reactivity/Atom";
import { plural, part, T, useGT } from "gt-react";
import { memo } from "react";

import { useArchivedThreadSnapshots } from "~/lib/archivedThreadsState";
import { cn } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { formatHeatmapDay, listWeekStartsOn } from "../../timestampFormat";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const LEVEL_CLASS_NAMES = [
  "bg-sidebar-foreground/8",
  "bg-success/30",
  "bg-success/50",
  "bg-success/75",
  "bg-success",
] as const;

const hoverCardThreadDayAtom = Atom.make<number | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("sidebar:hover-card-thread-day"),
);

/** Outlines `thread`'s day on the heatmap while its sidebar hover card is open; null clears it. */
export function showHoverCardThreadDay(
  thread: Parameters<typeof resolveThreadActivityTimestamp>[0] | null,
) {
  const timestamp = thread === null ? null : resolveThreadActivityTimestamp(thread);
  appAtomRegistry.set(
    hoverCardThreadDayAtom,
    timestamp === null ? null : startOfLocalDay(Date.parse(timestamp)),
  );
}

/**
 * Threads per day over the last 13 weeks, by last activity, archived ones included.
 * A day filters the list to it. Mounted only while shown, so the archive loads only then.
 */
export const SidebarActivityHeatmap = memo(function SidebarActivityHeatmap(props: {
  /** The list's visible threads. */
  threads: ReadonlyArray<EnvironmentThreadShell>;
  environmentIds: ReadonlyArray<EnvironmentId>;
  scopedProjectKeys: ReadonlySet<string> | null;
  delegatedUnderParent: ReadonlySet<string>;
  nowMs: number;
  selectedDay: number | null;
  onSelectDay: (day: number | null) => void;
}) {
  const gt = useGT();
  const hoveredDay = useAtomValue(hoverCardThreadDayAtom);
  const archived = useArchivedThreadSnapshots(props.environmentIds).snapshots;
  const threads = withVisibleArchivedThreads(props.threads, archived, {
    scopedProjectKeys: props.scopedProjectKeys,
    delegatedUnderParent: props.delegatedUnderParent,
  });
  const heatmap = buildActivityHeatmap(
    threads.flatMap((thread) => {
      const timestamp = resolveThreadActivityTimestamp(thread);
      return timestamp === null ? [] : [Date.parse(timestamp)];
    }),
    props.nowMs,
    listWeekStartsOn,
  );
  const firstDay = heatmap.columns[0]?.[0];
  return (
    <div className="px-2 pt-1 pb-1.5" data-testid="sidebar-activity-heatmap">
      <div
        role="group"
        aria-label={gt`Thread activity`}
        className="grid grid-flow-col grid-rows-7 gap-0.5"
      >
        {/* Days after today are left out; the grid flows by column, so their slots stay empty. */}
        {heatmap.columns.flatMap((week) =>
          week.flatMap((cell) => {
            if (cell === null) return [];
            const day = formatHeatmapDay(cell.dayStartMs);
            const description = gt`${{ day }}: ${plural(
              { count: cell.count },
              {
                one: part`${{ count: cell.count }} thread`,
                other: part`${{ count: cell.count }} threads`,
              },
            )}`;
            const selected = props.selectedDay === cell.dayStartMs;
            return (
              <SharedTooltipTrigger
                key={cell.dayStartMs}
                render={
                  <button
                    type="button"
                    aria-label={description}
                    aria-pressed={selected}
                    onClick={() => props.onSelectDay(selected ? null : cell.dayStartMs)}
                    className={cn(
                      "h-2 w-full cursor-pointer rounded-xs outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                      LEVEL_CLASS_NAMES[activityHeatmapLevel(cell.count, heatmap.maxCount)],
                      selected && "ring-1 ring-inset ring-sidebar-foreground",
                      // The hover card's day wins over the selected day's thinner ring.
                      hoveredDay === cell.dayStartMs && "ring-2 ring-inset ring-sidebar-foreground",
                    )}
                  />
                }
                label={description}
                side="bottom"
              />
            );
          }),
        )}
      </div>
      {props.selectedDay === null ? (
        <div className="mt-1 flex justify-between text-3xs text-secondary-label tabular-nums">
          <span>{firstDay ? formatHeatmapDay(firstDay.dayStartMs) : null}</span>
          <span>
            <T context="sidebar activity heatmap end">Today</T>
          </span>
        </div>
      ) : (
        <div className="mt-1 flex items-center justify-between gap-2 text-xs">
          <span className="min-w-0 truncate font-medium text-sidebar-foreground">
            {formatHeatmapDay(props.selectedDay)}
          </span>
          <button
            type="button"
            onClick={() => props.onSelectDay(null)}
            className="shrink-0 cursor-pointer rounded-sm text-info-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <T context="verb, removes the day filter">Clear</T>
          </button>
        </div>
      )}
    </div>
  );
});
