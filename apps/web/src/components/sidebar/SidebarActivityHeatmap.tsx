import {
  activityHeatmapLevel,
  buildActivityHeatmap,
} from "@t3tools/client-runtime/thread-list-view";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { plural, part, T, useGT } from "gt-react";
import { memo } from "react";

import { cn } from "~/lib/utils";
import { formatHeatmapDay, listWeekStartsOn } from "../../timestampFormat";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const LEVEL_CLASS_NAMES = [
  "bg-sidebar-foreground/8",
  "bg-success/30",
  "bg-success/50",
  "bg-success/75",
  "bg-success",
] as const;

/** Threads per day over the last 13 weeks, by last activity. A day filters the list to it. */
export const SidebarActivityHeatmap = memo(function SidebarActivityHeatmap(props: {
  threads: ReadonlyArray<
    Pick<EnvironmentThreadShell, "archivedAt" | "latestUserMessageAt" | "latestRun" | "updatedAt">
  >;
  nowMs: number;
  selectedDay: number | null;
  onSelectDay: (day: number | null) => void;
}) {
  const gt = useGT();
  const heatmap = buildActivityHeatmap(
    props.threads.flatMap((thread) => {
      if (thread.archivedAt !== null) return [];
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
        className="grid grid-flow-col grid-rows-7 gap-0.75"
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
                      "aspect-square w-full cursor-pointer rounded-xs outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                      LEVEL_CLASS_NAMES[activityHeatmapLevel(cell.count, heatmap.maxCount)],
                      selected && "ring-1 ring-inset ring-sidebar-foreground",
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
