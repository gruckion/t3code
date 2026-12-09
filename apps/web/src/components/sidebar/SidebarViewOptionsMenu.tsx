import { EllipsisIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import { useNavigate } from "@tanstack/react-router";
import type { ClientSettingsPatch } from "@t3tools/contracts/settings";

import { updateClientSettings, useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useSidebarMobile } from "../ui/sidebar";
import {
  isSidebarRowItemVisible,
  resolveSidebarRowLayout,
  setSidebarRowItemVisible,
  storedSidebarRowLayout,
  type SidebarRowItemId,
} from "./sidebarRowLayout";

export function SidebarViewOptionsMenu({ onBackdrop }: { onBackdrop: boolean }) {
  const gt = useGT();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const options = useClientSettings((settings) => ({
    sidebarActivityHeatmap: settings.sidebarActivityHeatmap,
    sidebarGroupByDate: settings.sidebarGroupByDate,
    sidebarSortActiveByTime: settings.sidebarSortActiveByTime,
    sidebarCompactRows: settings.sidebarCompactRows,
    sidebarCompactStatusText: settings.sidebarCompactStatusText,
    sidebarShortIssueKeys: settings.sidebarShortIssueKeys,
    sidebarHideIssueKeyInTitle: settings.sidebarHideIssueKeyInTitle,
  }));
  const layout = resolveSidebarRowLayout(
    useClientSettings((settings) => settings.sidebarRowLayout),
  );
  const label = gt`View options`;
  const save = (patch: ClientSettingsPatch) => void updateClientSettings(patch);
  const toggleRowItem = (id: SidebarRowItemId) => (checked: boolean) =>
    save({
      sidebarRowLayout: storedSidebarRowLayout(setSidebarRowItemVisible(layout, id, checked)),
    });
  const openRowLayoutSettings = () => {
    if (isMobile) setOpenMobile(false);
    void navigate({ to: "/settings/appearance", hash: "sidebar-row-layout" });
  };
  return (
    <Menu>
      <SharedTooltipTrigger
        render={
          <MenuTrigger
            render={
              <Button
                aria-label={label}
                className={cn(
                  "[-webkit-app-region:no-drag]",
                  onBackdrop && "relative top-auto translate-y-0",
                )}
                size="icon-sm"
                variant={onBackdrop ? "media-navigation" : "ghost"}
              />
            }
          />
        }
        label={label}
        side="bottom"
      >
        <EllipsisIcon className="size-3.5" />
      </SharedTooltipTrigger>
      <MenuPopup align="start" className="min-w-60">
        <MenuGroup>
          <MenuGroupLabel>
            <T context="sidebar view options section">Layout</T>
          </MenuGroupLabel>
          <MenuCheckboxItem
            variant="switch"
            checked={options.sidebarActivityHeatmap}
            onCheckedChange={(checked) => save({ sidebarActivityHeatmap: checked })}
          >
            <T>Activity heatmap</T>
          </MenuCheckboxItem>
          <MenuCheckboxItem
            variant="switch"
            checked={options.sidebarGroupByDate}
            onCheckedChange={(checked) => save({ sidebarGroupByDate: checked })}
          >
            <T>Group by date</T>
          </MenuCheckboxItem>
          <MenuCheckboxItem
            variant="switch"
            checked={options.sidebarSortActiveByTime}
            onCheckedChange={(checked) => save({ sidebarSortActiveByTime: checked })}
          >
            <T>Sort active by time</T>
          </MenuCheckboxItem>
          <MenuCheckboxItem
            variant="switch"
            checked={options.sidebarCompactRows}
            onCheckedChange={(checked) => save({ sidebarCompactRows: checked })}
          >
            <T>Compact rows</T>
          </MenuCheckboxItem>
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel>
            <T>Show on rows</T>
          </MenuGroupLabel>
          <MenuCheckboxItem
            variant="switch"
            disabled={!options.sidebarCompactRows}
            checked={options.sidebarCompactStatusText}
            onCheckedChange={(checked) => save({ sidebarCompactStatusText: checked })}
          >
            <T>Status text</T>
          </MenuCheckboxItem>
          <MenuCheckboxItem
            variant="switch"
            checked={isSidebarRowItemVisible(layout, "projectName")}
            onCheckedChange={toggleRowItem("projectName")}
          >
            <T>Project name</T>
          </MenuCheckboxItem>
          <MenuCheckboxItem
            variant="switch"
            disabled={!options.sidebarCompactRows}
            checked={options.sidebarShortIssueKeys}
            onCheckedChange={(checked) => save({ sidebarShortIssueKeys: checked })}
          >
            <T>Short ticket</T>
          </MenuCheckboxItem>
          <MenuCheckboxItem
            variant="switch"
            checked={isSidebarRowItemVisible(layout, "environment")}
            onCheckedChange={toggleRowItem("environment")}
          >
            <T>Machine name</T>
          </MenuCheckboxItem>
          <MenuCheckboxItem
            variant="switch"
            checked={options.sidebarHideIssueKeyInTitle}
            onCheckedChange={(checked) => save({ sidebarHideIssueKeyInTitle: checked })}
          >
            <T>Hide ticket in title</T>
          </MenuCheckboxItem>
        </MenuGroup>
        <MenuSeparator />
        <MenuItem onClick={openRowLayoutSettings}>
          <T>More row layout options…</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
