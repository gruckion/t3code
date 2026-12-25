import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  filterVisibleThreadListThreads,
  withVisibleArchivedThreads,
} from "@t3tools/client-runtime/state/thread-list";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import {
  activityHeatmapLevel,
  buildActivityHeatmap,
  startOfLocalDay,
  type ActivityHeatmap,
} from "@t3tools/client-runtime/thread-list-view";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { part, plural, useGT } from "gt-react-native";
import { memo, useMemo } from "react";
import { Pressable, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { useFormattingLocale } from "../../i18n/formattingLocale";
import { cn } from "../../lib/cn";
import { useArchivedThreadSnapshots } from "../archive/useArchivedThreadSnapshots";

const LEVEL_OPACITY = [1, 0.3, 0.5, 0.75, 1] as const;

const NO_ENVIRONMENTS: ReadonlyArray<EnvironmentId> = [];

/**
 * Per-day thread counts over the last 13 weeks, from the threads the list holds plus archived
 * ones in the same scope. The archive loads only while the heatmap is enabled.
 */
export function useThreadActivityHeatmap(input: {
  readonly enabled: boolean;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  /** Environments whose archive counts. */
  readonly environmentIds: ReadonlyArray<EnvironmentId>;
  readonly environmentId: EnvironmentId | null;
  readonly projectRefs: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId;
  }> | null;
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly now: string;
}): ActivityHeatmap | null {
  const { enabled, threads, environmentId, projectRefs, delegatedUnderParent } = input;
  const archived = useArchivedThreadSnapshots(
    enabled ? input.environmentIds : NO_ENVIRONMENTS,
  ).snapshots;
  const todayMs = startOfLocalDay(Date.parse(input.now));
  return useMemo(() => {
    if (!enabled || Number.isNaN(todayMs)) return null;
    const options = {
      environmentId,
      scopedProjectKeys:
        projectRefs === null
          ? null
          : new Set(projectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`)),
      delegatedUnderParent,
    };
    const counted = withVisibleArchivedThreads(
      filterVisibleThreadListThreads(threads, options),
      archived,
      options,
    );
    const timestamps = counted.flatMap((thread) => {
      const ms = Date.parse(resolveThreadActivityTimestamp(thread) ?? thread.createdAt);
      return Number.isNaN(ms) ? [] : [ms];
    });
    return buildActivityHeatmap(timestamps, todayMs, 1);
  }, [enabled, threads, archived, environmentId, projectRefs, delegatedUnderParent, todayMs]);
}

function heatmapsEqual(left: ActivityHeatmap, right: ActivityHeatmap): boolean {
  if (left === right) return true;
  if (left.maxCount !== right.maxCount || left.columns.length !== right.columns.length) {
    return false;
  }
  return left.columns.every((column, columnIndex) =>
    column.every((cell, dayIndex) => {
      const other = right.columns[columnIndex]?.[dayIndex];
      return cell === null
        ? other === null
        : other != null && other.dayStartMs === cell.dayStartMs && other.count === cell.count;
    }),
  );
}

interface ThreadListActivityHeatmapProps {
  readonly heatmap: ActivityHeatmap;
  readonly selectedDayStartMs: number | null;
  readonly onSelectDay: (dayStartMs: number | null) => void;
  readonly pane?: "screen" | "sidebar";
}

/** GitHub-style activity grid above the thread list; a day narrows the list to it. */
export const ThreadListActivityHeatmap = memo(
  function ThreadListActivityHeatmap(props: ThreadListActivityHeatmapProps) {
    const gt = useGT();
    const locale = useFormattingLocale();
    const { dayFormat, rangeFormat } = useMemo(
      () => ({
        dayFormat: new Intl.DateTimeFormat(locale, {
          weekday: "short",
          day: "numeric",
          month: "short",
        }),
        rangeFormat: new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }),
      }),
      [locale],
    );
    const sidebarPane = props.pane === "sidebar";
    const mutedText = sidebarPane ? "text-drawer-foreground-muted" : "text-foreground-muted";
    const firstDay = props.heatmap.columns[0]?.[0];
    const { selectedDayStartMs, onSelectDay } = props;
    return (
      <View className={cn("gap-1 pb-2 pt-1", sidebarPane ? "px-3" : "px-5")}>
        <View className="flex-row gap-[3px]">
          {props.heatmap.columns.map((column) => (
            <View key={String(column[0]?.dayStartMs)} className="flex-1 gap-[3px]">
              {column.map((cell) => {
                // Days after today have no cell.
                if (cell === null) return null;
                const level = activityHeatmapLevel(cell.count, props.heatmap.maxCount);
                const selected = cell.dayStartMs === selectedDayStartMs;
                return (
                  <Pressable
                    key={cell.dayStartMs}
                    accessibilityRole="button"
                    accessibilityState={{ selected, disabled: cell.count === 0 }}
                    accessibilityLabel={gt`${plural(
                      { count: cell.count },
                      {
                        one: part`${{ day: dayFormat.format(cell.dayStartMs) }}, ${{ count: cell.count }} thread`,
                        other: part`${{ day: dayFormat.format(cell.dayStartMs) }}, ${{ count: cell.count }} threads`,
                      },
                    )}`}
                    disabled={cell.count === 0}
                    hitSlop={2}
                    onPress={() => onSelectDay(selected ? null : cell.dayStartMs)}
                    className={cn(
                      "aspect-square rounded-[2px]",
                      level === 0 ? "bg-border" : "bg-adaptive-emerald-600-400",
                      selected && "border-[1.5px] border-foreground",
                    )}
                    style={{ opacity: LEVEL_OPACITY[level] }}
                  />
                );
              })}
            </View>
          ))}
        </View>
        <View className="flex-row justify-between">
          <Text className={cn("text-[10px]", mutedText)}>
            {firstDay ? rangeFormat.format(firstDay.dayStartMs) : null}
          </Text>
          <Text className={cn("text-[10px]", mutedText)}>
            {gt({ context: "the last day of the activity heatmap" })`Today`}
          </Text>
        </View>
        {selectedDayStartMs === null ? null : (
          <View className="flex-row items-center justify-between">
            <Text className={cn("text-xs", mutedText)}>{dayFormat.format(selectedDayStartMs)}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Clear day filter`}
              className="-my-2 py-2 pl-4"
              onPress={() => onSelectDay(null)}
            >
              <Text className="text-xs font-t3-medium text-primary-text">
                {gt({ context: "verb, removes the day filter" })`Clear`}
              </Text>
            </Pressable>
          </View>
        )}
      </View>
    );
  },
  (previous, next) =>
    previous.selectedDayStartMs === next.selectedDayStartMs &&
    previous.onSelectDay === next.onSelectDay &&
    previous.pane === next.pane &&
    heatmapsEqual(previous.heatmap, next.heatmap),
);
