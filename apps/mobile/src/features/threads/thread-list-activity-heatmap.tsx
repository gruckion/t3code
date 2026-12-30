import type { MenuAction } from "@react-native-menu/menu";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  filterVisibleThreadListThreads,
  withVisibleArchivedThreads,
} from "@t3tools/client-runtime/state/thread-list";
import {
  activityDaysByMonth,
  activityHeatmapLevel,
  activityHeatmapsEqual,
  buildActivityHeatmap,
  startOfLocalDay,
  threadActivityTimestampMs,
  type ActivityHeatmap,
} from "@t3tools/client-runtime/thread-list-view";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { part, plural, useGT } from "gt-react-native";
import { memo, useMemo, useState } from "react";
import { Pressable, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { Menu } from "../../components/ui/Menu";
import { useFormattingLocale } from "../../i18n/formattingLocale";
import { cn } from "../../lib/cn";
import { useArchivedThreadSnapshots } from "../archive/useArchivedThreadSnapshots";

const LEVEL_OPACITY = [1, 0.3, 0.5, 0.75, 1] as const;

const NO_ENVIRONMENTS: ReadonlyArray<EnvironmentId> = [];

export function useThreadActivityDay(enabled: boolean, searching: boolean) {
  const [day, selectDay] = useState<number | null>(null);
  if (!enabled && day !== null) selectDay(null);
  return [enabled && !searching ? day : null, selectDay] as const;
}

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
    return buildActivityHeatmap(counted.map(threadActivityTimestampMs), todayMs, 1);
  }, [enabled, threads, archived, environmentId, projectRefs, delegatedUnderParent, todayMs]);
}

interface ThreadListActivityHeatmapProps {
  readonly heatmap: ActivityHeatmap;
  readonly selectedDayStartMs: number | null;
  readonly onSelectDay: (dayStartMs: number | null) => void;
  readonly pane?: "screen" | "sidebar";
}

/** The grid previews activity while the native menu gives every date a full-size row. */
export const ThreadListActivityHeatmap = memo(
  function ThreadListActivityHeatmap(props: ThreadListActivityHeatmapProps) {
    const gt = useGT();
    const locale = useFormattingLocale();
    const { dayFormat, monthFormat } = useMemo(
      () => ({
        dayFormat: new Intl.DateTimeFormat(locale, {
          weekday: "short",
          day: "numeric",
          month: "short",
        }),
        monthFormat: new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }),
      }),
      [locale],
    );
    const { heatmap, selectedDayStartMs, onSelectDay } = props;
    const sidebarPane = props.pane === "sidebar";
    const title = gt`Thread activity`;
    const detail =
      selectedDayStartMs === null ? gt`Last 13 weeks` : dayFormat.format(selectedDayStartMs);
    const actions: MenuAction[] = [
      {
        id: "all",
        title: gt`All dates`,
        state: selectedDayStartMs === null ? "on" : "off",
      },
      ...activityDaysByMonth(heatmap).map(({ monthStartMs, days }): MenuAction => ({
        id: `month:${monthStartMs}`,
        title: monthFormat.format(monthStartMs),
        displayInline: true,
        subactions: days.map(({ count, dayStartMs }) => {
          const day = dayFormat.format(dayStartMs);
          return {
            id: String(dayStartMs),
            title: gt`${plural(
              { count },
              {
                one: part`${{ day }}, ${{ count }} thread`,
                other: part`${{ day }}, ${{ count }} threads`,
              },
            )}`,
            state: dayStartMs === selectedDayStartMs ? "on" : "off",
          };
        }),
      })),
    ];
    return (
      <View className={cn("pb-2 pt-1", sidebarPane ? "px-3" : "px-5")}>
        <Menu
          title={title}
          actions={actions}
          onPressAction={({ nativeEvent: { event } }) =>
            onSelectDay(event === "all" ? null : Number(event))
          }
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${title}, ${detail}`}
            className={cn(
              "min-h-16 flex-row items-center gap-3 rounded-2xl border border-border px-3 py-2",
              sidebarPane ? "bg-drawer" : "bg-grouped-card",
            )}
          >
            <View className="min-w-0 flex-1 gap-0.5">
              <Text
                className={cn("text-sm font-t3-semibold", sidebarPane && "text-drawer-foreground")}
                numberOfLines={1}
              >
                {title}
              </Text>
              <Text
                className={cn(
                  "text-xs",
                  sidebarPane ? "text-drawer-foreground-muted" : "text-foreground-muted",
                )}
                numberOfLines={1}
              >
                {detail}
              </Text>
            </View>
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              className="flex-row gap-0.5"
            >
              {heatmap.columns.map((column) => (
                <View key={String(column[0]?.dayStartMs)} className="w-1.5 gap-0.5">
                  {column.map((cell) => {
                    if (cell === null) return null;
                    const level = activityHeatmapLevel(cell.count, heatmap.maxCount);
                    const selected = cell.dayStartMs === selectedDayStartMs;
                    return (
                      <View
                        key={cell.dayStartMs}
                        className={cn(
                          "size-1.5 rounded-[1.5px]",
                          level === 0 ? "bg-foreground/12" : "bg-adaptive-emerald-600-400",
                          selected && "border border-foreground",
                        )}
                        style={{ opacity: selected ? 1 : LEVEL_OPACITY[level] }}
                      />
                    );
                  })}
                </View>
              ))}
            </View>
            <SymbolView name="chevron.down" size={11} tintColorClassName="accent-icon-muted" />
          </Pressable>
        </Menu>
      </View>
    );
  },
  (previous, next) =>
    previous.selectedDayStartMs === next.selectedDayStartMs &&
    previous.onSelectDay === next.onSelectDay &&
    previous.pane === next.pane &&
    activityHeatmapsEqual(previous.heatmap, next.heatmap),
);
