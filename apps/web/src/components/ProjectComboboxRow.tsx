import type { ProjectThreadCounts } from "@t3tools/client-runtime/state/thread-list";
import { useGT } from "gt-react";
import { CircleDashedIcon } from "lucide-react";
import type { ReactNode } from "react";

import { SharedTooltipTrigger } from "./ui/shared-tooltip";

/** Settings shows only on the highlighted row, in place of the counts; the pin keeps the far-right column. */
export function ProjectRowActions(props: {
  readonly counts?: ReactNode;
  readonly settings?: ReactNode;
  readonly pin?: ReactNode;
}) {
  return (
    <span className="ml-auto flex shrink-0 items-center pointer-coarse:gap-1">
      {props.counts ? (
        <span className="flex pointer-fine:in-data-highlighted:hidden">{props.counts}</span>
      ) : null}
      {props.settings ? (
        <span
          className={
            props.counts
              ? "flex pointer-fine:hidden pointer-fine:in-data-highlighted:flex"
              : "flex pointer-fine:invisible pointer-fine:in-data-highlighted:visible"
          }
        >
          {props.settings}
        </span>
      ) : null}
      {props.pin ?? <span className="size-7 sm:size-6" />}
    </span>
  );
}

export function ProjectThreadCountsBadge(props: { readonly counts: ProjectThreadCounts }) {
  const gt = useGT();
  const { working, unsettled } = props.counts;
  if (working === 0 && unsettled === 0) return null;
  const label = gt`${{ working }} working, ${{ unsettled }} unsettled`;
  return (
    <SharedTooltipTrigger
      render={
        <span
          role="img"
          aria-label={label}
          className="flex shrink-0 items-center gap-1.5 px-1 text-xs tabular-nums"
        />
      }
      label={label}
    >
      {working > 0 ? (
        <span className="flex items-center gap-0.5 text-info-foreground">
          <CircleDashedIcon aria-hidden className="size-3" />
          {working}
        </span>
      ) : null}
      {unsettled > 0 ? <span className="text-muted-foreground">{unsettled}</span> : null}
    </SharedTooltipTrigger>
  );
}
