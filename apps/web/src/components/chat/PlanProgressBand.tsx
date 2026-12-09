import type { OrchestrationV2PlanStep } from "@t3tools/contracts";
import { CheckIcon } from "lucide-react";
import { msg, useGT, useMessages, type Msg } from "gt-react";

import { cn } from "../../lib/utils";
import type { ProgressBarPlan } from "../../session-logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const STEP_STATUS = {
  pending: msg({ context: "progress bar step that has not started" })`Pending`,
  running: msg("In progress"),
  completed: msg("Done"),
} satisfies Record<OrchestrationV2PlanStep["status"], string | Msg>;

function ProgressBar({ bar }: { readonly bar: ProgressBarPlan }) {
  const gt = useGT();
  const m = useMessages();
  const steps = bar.stages.flatMap((stage) => stage.steps);
  const done = steps.filter((step) => step.status === "completed").length;
  const percent = steps.length === 0 ? 0 : Math.round((done / steps.length) * 100);
  const isDone = bar.state === "done";
  const current =
    bar.state === "error"
      ? "bg-destructive"
      : bar.state === "needs_input"
        ? "bg-warning"
        : "bg-primary/60";
  return (
    <div
      role="progressbar"
      aria-label={bar.title}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className="flex h-6 min-w-0 items-center gap-2 px-2.5 text-xs"
    >
      <span className="w-32 shrink-0 truncate text-foreground/80">{bar.title}</span>
      <div className="flex h-1.5 min-w-0 flex-1 gap-1">
        {bar.stages.map((stage) => (
          <div
            key={stage.steps[0]?.id ?? stage.name}
            className="flex min-w-0 flex-1 gap-px"
            style={{ flexGrow: stage.steps.length }}
          >
            {stage.steps.map((step) => (
              <SharedTooltipTrigger
                key={step.id}
                label={`${stage.name} · ${step.text}: ${m(STEP_STATUS[step.status])}`}
                render={
                  <span
                    className={cn(
                      "h-full min-w-0 flex-1 first:rounded-l-full last:rounded-r-full",
                      step.status === "completed"
                        ? isDone
                          ? "bg-success"
                          : "bg-primary"
                        : step.status === "running"
                          ? current
                          : "bg-muted",
                    )}
                  />
                }
              />
            ))}
          </div>
        ))}
      </div>
      {isDone ? (
        <CheckIcon aria-label={gt`Done`} className="size-3.5 shrink-0 text-success-foreground" />
      ) : (
        <span className="w-8 shrink-0 text-right text-2xs font-medium tabular-nums text-muted-foreground">
          {percent}%
        </span>
      )}
    </div>
  );
}

/** The agent's live progress bars, above the composer while any is open. */
export function PlanProgressBand({ bars }: { readonly bars: ReadonlyArray<ProgressBarPlan> }) {
  if (bars.length === 0) return null;
  return (
    <div className="mb-2 flex flex-col rounded-lg border border-border bg-background py-1">
      {bars.map((bar) => (
        <ProgressBar key={bar.id} bar={bar} />
      ))}
    </div>
  );
}
