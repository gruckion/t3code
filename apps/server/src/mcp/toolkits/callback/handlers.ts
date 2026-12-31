import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";

import * as ServerConfig from "../../../config.ts";
import { callbackStore } from "../../../speech/callbackStore.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { CallbackToolkit } from "./tools.ts";

const handlers = {
  t3_callback: McpToolAccess.actsAsCaller((input, activeRunId) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const { thread } = yield* McpInvocationContext.requireThreadScope(scope, "t3_callback");
      const { stateDir } = yield* ServerConfig.ServerConfig;
      return yield* Effect.try({
        try: () => ({
          result: callbackStore(stateDir + "/voice-callbacks").command(
            thread.threadId,
            input,
            input.runId ?? activeRunId ?? undefined,
          ),
        }),
        catch: (error) =>
          new OrchestratorMcpFailure({
            code: "invalid_request",
            message: error instanceof Error ? error.message : "The callback could not be changed.",
          }),
      });
    }),
  ),
} satisfies McpToolAccess.Handlers<typeof CallbackToolkit.tools>;

export const layer = McpToolAccess.toLayer(CallbackToolkit, handlers);
