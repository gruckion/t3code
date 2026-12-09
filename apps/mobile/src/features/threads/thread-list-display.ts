import { useAtomValue } from "@effect/atom-react";
import {
  isSidebarRowItemVisible,
  MOBILE_DEFAULT_STORED_LAYOUT,
  resolveSidebarRowLayout,
  setSidebarRowItemVisible,
  storedSidebarRowLayout,
} from "@t3tools/client-runtime/thread-row-layout";
import { AsyncResult } from "effect/reactivity";
import { msg, useMessages } from "gt-react-native";
import { useMemo } from "react";

import type { AppBarMenuItem } from "../../components/ui/AppBar.types";
import type { Preferences } from "../../persistence/mobile-preferences";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";
import { useThreadRowLayout } from "./thread-row-layout";

type DisplayKey =
  | "sidebarActivityHeatmap"
  | "sidebarGroupByDate"
  | "sidebarSortActiveByTime"
  | "sidebarCompactRows"
  | "sidebarCompactStatusText"
  | "sidebarShortIssueKeys"
  | "sidebarHideIssueKeyInTitle";

export type ThreadListDisplay = Readonly<Record<DisplayKey, boolean>>;

// The same keys and defaults as the web client's settings.
const DEFAULT_DISPLAY: ThreadListDisplay = {
  sidebarActivityHeatmap: false,
  sidebarGroupByDate: false,
  sidebarSortActiveByTime: false,
  sidebarCompactRows: false,
  sidebarCompactStatusText: false,
  sidebarShortIssueKeys: true,
  sidebarHideIssueKeyInTitle: false,
};

function readDisplay(preferences: Preferences, key: DisplayKey): boolean {
  return preferences[key] ?? DEFAULT_DISPLAY[key];
}

/** How the thread list draws its rows, saved on this device. */
export function useThreadListDisplay(): ThreadListDisplay {
  const preferences = useAtomValue(mobilePreferencesAtom);
  const value: Preferences = AsyncResult.isSuccess(preferences) ? preferences.value : {};
  const sidebarActivityHeatmap = readDisplay(value, "sidebarActivityHeatmap");
  const sidebarGroupByDate = readDisplay(value, "sidebarGroupByDate");
  const sidebarSortActiveByTime = readDisplay(value, "sidebarSortActiveByTime");
  const sidebarCompactRows = readDisplay(value, "sidebarCompactRows");
  const sidebarCompactStatusText = readDisplay(value, "sidebarCompactStatusText");
  const sidebarShortIssueKeys = readDisplay(value, "sidebarShortIssueKeys");
  const sidebarHideIssueKeyInTitle = readDisplay(value, "sidebarHideIssueKeyInTitle");
  return useMemo(
    () => ({
      sidebarActivityHeatmap,
      sidebarGroupByDate,
      sidebarSortActiveByTime,
      sidebarCompactRows,
      sidebarCompactStatusText,
      sidebarShortIssueKeys,
      sidebarHideIssueKeyInTitle,
    }),
    [
      sidebarActivityHeatmap,
      sidebarGroupByDate,
      sidebarSortActiveByTime,
      sidebarCompactRows,
      sidebarCompactStatusText,
      sidebarShortIssueKeys,
      sidebarHideIssueKeyInTitle,
    ],
  );
}

/** The thread list header's Display submenu: list layout switches and what rows show. */
export type ThreadListDisplayMenuItem = Extract<AppBarMenuItem, { readonly items: unknown }>;

export function useThreadListDisplayMenuItem(): ThreadListDisplayMenuItem {
  const resolve = useMessages();
  const display = useThreadListDisplay();
  const rowLayout = useThreadRowLayout();
  const loaded = AsyncResult.isSuccess(useAtomValue(mobilePreferencesAtom));
  const save = useAtomCommand(saveMobilePreferences);
  // Transforms read the newest saved value, so quick presses never undo one another.
  const toggle = (key: DisplayKey) => {
    if (!loaded) return;
    void save({
      transform: (current) => {
        const patch: { -readonly [K in DisplayKey]?: boolean } = {};
        patch[key] = !readDisplay(current, key);
        return patch;
      },
    });
  };
  const toggleRowItem = (id: "projectName" | "environment") => {
    if (!loaded) return;
    void save({
      transform: (current) => {
        const layout = resolveSidebarRowLayout(
          current.threadRowLayout ?? {},
          MOBILE_DEFAULT_STORED_LAYOUT,
        );
        const next = setSidebarRowItemVisible(
          layout,
          id,
          !isSidebarRowItemVisible(layout, id),
          MOBILE_DEFAULT_STORED_LAYOUT,
        );
        return { threadRowLayout: storedSidebarRowLayout(next, MOBILE_DEFAULT_STORED_LAYOUT) };
      },
    });
  };
  const compact = display.sidebarCompactRows;
  return {
    id: "display",
    title: resolve(msg({ context: "menu of thread list display options" })`Display`),
    icon: "ellipsis.circle",
    items: [
      {
        id: "display:heatmap",
        title: resolve(msg("Activity heatmap")),
        selected: display.sidebarActivityHeatmap,
        onPress: () => toggle("sidebarActivityHeatmap"),
      },
      {
        id: "display:group-by-date",
        title: resolve(msg("Group by date")),
        selected: display.sidebarGroupByDate,
        onPress: () => toggle("sidebarGroupByDate"),
      },
      {
        id: "display:sort-active-by-time",
        title: resolve(msg("Sort active by time")),
        selected: display.sidebarSortActiveByTime,
        onPress: () => toggle("sidebarSortActiveByTime"),
      },
      {
        id: "display:compact",
        title: resolve(msg("Compact rows")),
        selected: compact,
        onPress: () => toggle("sidebarCompactRows"),
      },
      {
        id: "display:rows",
        title: resolve(msg("Show on rows")),
        inline: true,
        items: [
          {
            id: "display:status-text",
            title: resolve(msg("Status text")),
            selected: display.sidebarCompactStatusText,
            disabled: !compact,
            onPress: () => toggle("sidebarCompactStatusText"),
          },
          {
            id: "display:project-name",
            title: resolve(msg("Project name")),
            selected: isSidebarRowItemVisible(rowLayout, "projectName"),
            onPress: () => toggleRowItem("projectName"),
          },
          {
            id: "display:short-ticket",
            title: resolve(msg("Short ticket")),
            selected: display.sidebarShortIssueKeys,
            disabled: !compact,
            onPress: () => toggle("sidebarShortIssueKeys"),
          },
          {
            id: "display:machine-name",
            title: resolve(msg("Machine name")),
            selected: isSidebarRowItemVisible(rowLayout, "environment"),
            onPress: () => toggleRowItem("environment"),
          },
          {
            id: "display:hide-ticket",
            title: resolve(msg("Hide ticket in title")),
            selected: display.sidebarHideIssueKeyInTitle,
            onPress: () => toggle("sidebarHideIssueKeyInTitle"),
          },
        ],
      },
    ],
  };
}
