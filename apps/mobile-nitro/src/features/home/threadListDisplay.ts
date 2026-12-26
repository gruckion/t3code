import { msg } from "gt-i18n";

export const THREAD_LIST_DISPLAY_TITLE = msg({
  context: "menu of thread list display options",
})`Display`;

export const THREAD_LIST_DISPLAY_OPTIONS = [
  { key: "sidebarActivityHeatmap", title: msg("Activity heatmap"), icon: "calendar" },
  { key: "sidebarCompactRows", title: msg("Compact rows"), icon: "list.bullet" },
] as const;
