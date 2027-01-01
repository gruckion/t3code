import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Schema from "effect/Schema";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";

import * as ServerConfig from "../../../config.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const CallbackTool = Tool.make("t3_callback", {
  description:
    "Call the user back by Live Voice about this thread: when they ask to be called, phoned or rung at a time, when you finish, or if you get blocked. `schedule` needs `when`; `update`, `cancel` and `trigger` need `id` (from `schedule` or `list`). For a condition only you can judge, such as 2-3 solutions ready, schedule `milestone`, keep working, then `trigger` its id with a `summary` once you have verified it. T3 fires the others itself; `done` and `blocked` follow your current run, so schedule before you work. Not for agent work at a time: `schedule_task`.",
  parameters: Schema.Struct({
    action: Schema.Literals(["schedule", "update", "cancel", "list", "trigger"]),
    id: Schema.optionalKey(Schema.String),
    when: Schema.optionalKey(
      Schema.Literals([
        "delay",
        "at",
        "done",
        "blocked",
        "done_or_blocked",
        "milestone",
        "still_running",
      ]).annotate({
        description:
          "`delay`: after `seconds`. `still_running`: after `seconds`, only if the run is still working.",
      }),
    ),
    seconds: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
    at: Schema.optionalKey(
      Schema.String.annotate({
        description: "ISO 8601 with offset.",
      }),
    ),
    reason: Schema.optionalKey(
      Schema.String.annotate({
        description: "What the call is about.",
      }),
    ),
    summary: Schema.optionalKey(
      Schema.String.annotate({
        description: "What to tell the user.",
      }),
    ),
    runId: Schema.optionalKey(
      Schema.String.annotate({
        description: "Default: your current run.",
      }),
    ),
    requestId: Schema.optionalKey(Schema.String.annotate({ description: "Retry key." })),
  }),
  success: Schema.Struct({ result: Schema.Unknown }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ServerConfig.ServerConfig,
    ThreadManagementService.ThreadManagementService,
  ],
})
  .annotate(Tool.Title, "Call the user back")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const CallbackToolkit = Toolkit.make(CallbackTool);
