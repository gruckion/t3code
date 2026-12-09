import type { OrchestrationV2PlanArtifact, OrchestrationV2PlanStep } from "@t3tools/contracts";

import { field, text } from "../unknownField.ts";

/** The tool of the plan-progress Claude Code plugin (github.com/zycck/claude-mods). */
export const CLAUDE_PLAN_PROGRESS_TOOL = "mcp__plan-progress__plan_progress";

export type ClaudePlanProgressBar = Pick<
  Extract<OrchestrationV2PlanArtifact, { readonly kind: "progress_bar" }>,
  "barId" | "title" | "state" | "stages"
>;
type BarState = ClaudePlanProgressBar["state"];

// The plugin answers every accepted call with `<id>: <pos>/<total>, <state>`, then
// `, active "<step>"` while a step runs and `, agents N running of M` while it tracks agents.
const RESULT =
  /^([^:\s]+): (\d+)\/(\d+), (running|needs_input|error|done)(?:, active "(.*?)")?(?:, agents \d+ running of \d+)?$/su;

const isBarState = (value: string | undefined): value is BarState =>
  value === "running" || value === "needs_input" || value === "error" || value === "done";

function stepTitles(value: unknown): ReadonlyArray<string> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((step) => {
    const title = typeof step === "string" ? text(step) : text(field(step, "title"));
    return [title ?? "Step"];
  });
}

// The plugin reads a breakdown as stages of steps, or one flat list of steps under the title.
function sentStages(input: unknown): ReadonlyArray<{ name: string; steps: ReadonlyArray<string> }> {
  const stages = field(input, "stages");
  if (Array.isArray(stages) && stages.length > 0) {
    return stages
      .map((stage) => ({
        name: text(field(stage, "name")) ?? text(field(stage, "title")) ?? "Stage",
        steps: stepTitles(field(stage, "steps")),
      }))
      .filter((stage) => stage.steps.length > 0);
  }
  const steps = stepTitles(field(input, "steps"));
  return steps.length === 0 ? [] : [{ name: text(field(input, "title")) ?? "Tasks", steps }];
}

/**
 * The bar after one plan_progress call. Updates send only deltas, so the step names come from
 * the last breakdown sent and the position, state and active step from the plugin's result.
 * Steps finish in order as far as the result shows: the first `pos` steps other than the active one.
 */
export function applyClaudePlanProgressCall(
  previousBar: (barId: string) => ClaudePlanProgressBar | undefined,
  input: unknown,
  result: string,
): ClaudePlanProgressBar | undefined {
  const match = RESULT.exec(result.trim());
  const barId = text(match?.[1]);
  const state = match?.[4];
  if (match === null || barId === undefined || !isBarState(state)) return undefined;
  const previous = previousBar(barId);
  const position = Number(match[2]);
  const total = Number(match[3]);
  const active = match[5];

  const sent = sentStages(input);
  const known =
    sent.length > 0
      ? sent
      : (previous?.stages.map((stage) => ({
          name: stage.name,
          steps: stage.steps.map((step) => step.text),
        })) ?? []);
  const title = text(field(input, "title")) ?? previous?.title ?? barId;
  // A bar made before this server saw it (a resumed session) still has a size to draw.
  const names =
    known.reduce((count, stage) => count + stage.steps.length, 0) === total
      ? known
      : [{ name: title, steps: Array.from({ length: total }, (_, index) => `Step ${index + 1}`) }];

  const flat = names.flatMap((stage) => stage.steps);
  const activeIndex =
    state === "done" || active === undefined ? -1 : flat.findIndex((step) => step === active);
  let finished = state === "done" ? total : position;
  const statuses = flat.map((_, index): OrchestrationV2PlanStep["status"] => {
    if (index === activeIndex) return "running";
    if (finished > 0) {
      finished -= 1;
      return "completed";
    }
    return "pending";
  });

  let offset = 0;
  return {
    barId,
    title,
    state,
    stages: names.map((stage, stageIndex) => {
      const steps = stage.steps.map((step, stepIndex) => ({
        id: `${stageIndex}-${stepIndex}`,
        text: step,
        status: statuses[offset + stepIndex] ?? "pending",
      }));
      offset += stage.steps.length;
      return { name: stage.name, steps };
    }),
  };
}
