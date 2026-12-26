import { useAtomValue } from "@effect/atom-react";
import {
  filterVisibleThreadListThreads,
  withVisibleArchivedThreads,
} from "@t3tools/client-runtime/state/thread-list";
import { makeArchivedThreadsEnvironmentKey } from "@t3tools/client-runtime/state/threads";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  activityDaysByMonth,
  activityHeatmapLevel,
  buildActivityHeatmap,
  startOfLocalDay,
  threadActivityTimestampMs,
  type ActivityHeatmap,
} from "@t3tools/client-runtime/thread-list-view";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { themeColorWithAlpha } from "@t3tools/shared/mobileTheme";
import { msg, part, plural } from "gt-i18n";
import { useMemo } from "react";
import { Text, View } from "nitro-ui-renderer";

import { useFormattingLocale, useMessages } from "../../i18n/messages.ts";
import { archivedSnapshotsAtom } from "../../state/threads.ts";
import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { useTheme } from "../../ui/theme.ts";

const LEVEL_OPACITY = [0, 0.3, 0.5, 0.75, 1] as const;

export function useThreadActivityHeatmap(input: {
  readonly enabled: boolean;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly environmentIds: ReadonlyArray<EnvironmentId>;
  readonly environmentId: EnvironmentId | null;
  readonly projectRefs: ReadonlyArray<ScopedProjectRef> | null;
  readonly now: string;
}): ActivityHeatmap | null {
  const { enabled, threads, environmentId, projectRefs } = input;
  const archiveKey = makeArchivedThreadsEnvironmentKey(enabled ? input.environmentIds : []);
  const { snapshots } = useAtomValue(archivedSnapshotsAtom(archiveKey));
  const today = startOfLocalDay(Date.parse(input.now));
  return useMemo(() => {
    if (!enabled) return null;
    const options = {
      environmentId,
      scopedProjectKeys:
        projectRefs === null
          ? null
          : new Set(projectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`)),
    };
    const counted = withVisibleArchivedThreads(
      filterVisibleThreadListThreads(threads, options),
      snapshots,
      options,
    );
    return buildActivityHeatmap(counted.map(threadActivityTimestampMs), today, 1);
  }, [enabled, environmentId, projectRefs, snapshots, threads, today]);
}

export interface ThreadActivityHeatmapProps {
  readonly heatmap: ActivityHeatmap;
  readonly selectedDay: number | null;
  readonly onSelectDay: (day: number | null) => void;
}

export function ThreadActivityHeatmap({
  heatmap,
  selectedDay,
  onSelectDay,
}: ThreadActivityHeatmapProps) {
  const m = useMessages();
  const theme = useTheme();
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
  const title = m(msg("Thread activity"));
  const detail = selectedDay === null ? m(msg("Last 13 weeks")) : dayFormat.format(selectedDay);
  const items = [
    { id: "all", title: m(msg("All dates")), group: "", on: selectedDay === null },
    ...activityDaysByMonth(heatmap).flatMap(({ monthStartMs, days }) => {
      const group = monthFormat.format(monthStartMs);
      return days.map(({ count, dayStartMs }) => {
        const day = dayFormat.format(dayStartMs);
        return {
          id: String(dayStartMs),
          title: m(
            msg`${plural(
              { count },
              {
                one: part`${{ day }}, ${{ count }} thread`,
                other: part`${{ day }}, ${{ count }} threads`,
              },
            )}`,
          ),
          group,
          on: dayStartMs === selectedDay,
        };
      });
    }),
  ];
  return (
    <View layout={{ paddingLeft: 20, paddingRight: 20, paddingTop: 4, paddingBottom: 8 }}>
      <View
        layout={{
          minHeight: 64,
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 12,
          paddingVertical: 8,
          gap: 12,
          borderWidth: 1,
        }}
        style={{ background: theme.groupedCard, borderColor: theme.borderSubtle, cornerRadius: 16 }}
      >
        <View layout={{ flex: 1, gap: 2 }}>
          <Text fontSize={14} fontWeight="semibold" color={theme.foreground} numberOfLines={1}>
            {title}
          </Text>
          <Text fontSize={12} color={theme.secondary} numberOfLines={1}>
            {detail}
          </Text>
        </View>
        <View layout={{ flexDirection: "row", alignItems: "flex-start", gap: 2 }}>
          {heatmap.columns.map((column) => (
            <View key={column[0]?.dayStartMs} layout={{ width: 6, gap: 2 }}>
              {column.map((cell) => {
                if (cell === null) return null;
                const selected = cell.dayStartMs === selectedDay;
                const level = activityHeatmapLevel(cell.count, heatmap.maxCount);
                return (
                  <View
                    key={cell.dayStartMs}
                    layout={{ height: 6, borderWidth: selected ? 1 : 0 }}
                    style={{
                      background: level
                        ? themeColorWithAlpha(theme.online, selected ? 1 : LEVEL_OPACITY[level])
                        : themeColorWithAlpha(theme.foreground, 0.12),
                      borderColor: theme.foreground,
                      cornerRadius: 1.5,
                    }}
                  />
                );
              })}
            </View>
          ))}
        </View>
        <Icon name="chevron.down" size={11} color={theme.secondary} />
        <MenuOverlay
          items={items}
          onSelect={(id) => onSelectDay(id === "all" ? null : Number(id))}
          accessibilityTitle={`${title}, ${detail}`}
        />
      </View>
    </View>
  );
}
