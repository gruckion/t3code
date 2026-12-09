import { useGT } from "gt-react";

import { Switch } from "../ui/switch";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

/** The sidebar view options the sidebar's View options menu also toggles. */
export function SidebarViewSettings() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <>
      <SettingsRow
        {...searchableSetting("sidebar-activity-heatmap")}
        devicePreference
        description={gt`Show a grid of the last 13 weeks above the sidebar threads, one cell per day. Click a day to list only its threads.`}
        control={
          <Switch
            checked={settings.sidebarActivityHeatmap}
            onCheckedChange={(checked) => updateSettings({ sidebarActivityHeatmap: checked })}
            aria-label={gt`Activity heatmap`}
          />
        }
      />
      <SettingsRow
        {...searchableSetting("sidebar-group-by-date")}
        devicePreference
        description={gt`Put Today, Yesterday, and earlier headers in sidebar lists sorted by time, such as Settled and project folders.`}
        control={
          <Switch
            checked={settings.sidebarGroupByDate}
            onCheckedChange={(checked) => updateSettings({ sidebarGroupByDate: checked })}
            aria-label={gt`Group by date`}
          />
        }
      />
      <SettingsRow
        {...searchableSetting("sidebar-sort-active-by-time")}
        devicePreference
        description={gt`List Active threads newest first instead of in the order you dragged them. Turn it off to get your order back.`}
        control={
          <Switch
            checked={settings.sidebarSortActiveByTime}
            onCheckedChange={(checked) => updateSettings({ sidebarSortActiveByTime: checked })}
            aria-label={gt`Sort active by time`}
          />
        }
      />
      <SettingsRow
        {...searchableSetting("sidebar-compact-rows")}
        devicePreference
        description={gt`Show each sidebar thread on one short line with a status dot, its title, linked issue, and time.`}
        control={
          <Switch
            checked={settings.sidebarCompactRows}
            onCheckedChange={(checked) => updateSettings({ sidebarCompactRows: checked })}
            aria-label={gt`Compact rows`}
          />
        }
      >
        {settings.sidebarCompactRows ? (
          <div className="mt-2 mb-2 border-l-2 border-border/60 ps-3">
            <SettingsRow
              {...searchableSetting("sidebar-compact-status-text")}
              devicePreference
              className="px-0 py-2 sm:px-0"
              description={gt`Show a status such as Done or Woke as text instead of a colored dot.`}
              control={
                <Switch
                  checked={settings.sidebarCompactStatusText}
                  onCheckedChange={(checked) =>
                    updateSettings({ sidebarCompactStatusText: checked })
                  }
                  aria-label={gt`Status text`}
                />
              }
            />
            <SettingsRow
              {...searchableSetting("sidebar-short-issue-keys")}
              devicePreference
              className="px-0 py-2 sm:px-0"
              description={gt`Show a linked issue by its number, such as #5890 for SOL-5890.`}
              control={
                <Switch
                  checked={settings.sidebarShortIssueKeys}
                  onCheckedChange={(checked) => updateSettings({ sidebarShortIssueKeys: checked })}
                  aria-label={gt`Short ticket`}
                />
              }
            />
          </div>
        ) : null}
      </SettingsRow>
      <SettingsRow
        {...searchableSetting("sidebar-hide-issue-key-in-title")}
        devicePreference
        description={gt`When a thread title starts with the key of an issue linked to it, leave the key out of the sidebar title.`}
        control={
          <Switch
            checked={settings.sidebarHideIssueKeyInTitle}
            onCheckedChange={(checked) => updateSettings({ sidebarHideIssueKeyInTitle: checked })}
            aria-label={gt`Hide ticket in title`}
          />
        }
      />
    </>
  );
}
