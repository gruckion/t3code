import { expect, it } from "vite-plus/test";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import {
  OrchestratorCommandRejectedError,
  OrchestratorDispatchError,
  type OrchestratorV2Shape,
} from "../orchestration-v2/Orchestrator.ts";
import { makeVoiceSender } from "./voiceSender.ts";

const threadId = ThreadId.make("bound");
type Command = Parameters<OrchestratorV2Shape["dispatch"]>[0];

function setup(
  shell: object | null = {},
  authorized: Effect.Effect<boolean> = Effect.succeed(true),
  failure?: typeof OrchestratorCommandRejectedError | typeof OrchestratorDispatchError,
) {
  const commands: Command[] = [];
  const send = makeVoiceSender(
    {
      dispatch: (command) => {
        commands.push(command);
        const { commandId, type: commandType } = command;
        return failure
          ? Effect.fail(new failure({ commandId, commandType, cause: "No" }))
          : Effect.succeed({ sequence: 1, storedEvents: [] });
      },
    },
    {
      getThreadShell: () =>
        Effect.succeed(
          shell &&
            ({
              deletedAt: null,
              archivedAt: null,
              runtimeMode: "full-access",
              interactionMode: "default",
              ...shell,
            } as never),
        ),
    },
    threadId,
    "mobile",
    authorized,
  );
  return { commands, send };
}

it.each([
  ["auto", "auto_no_restart", "start_immediately"],
  ["steer", "steer_only", "start_immediately"],
  ["queue", "queue_only", "queue_after_active"],
] as const)(
  "sends %s to the bound thread with the client's strict intent",
  async (mode, intent, type) => {
    const { commands, send } = setup();
    expect(await send({ messageId: "m", text: "Hello", mode })).toBe("submitted");
    expect(commands).toMatchObject([
      {
        commandId: "voice-send:m",
        messageId: "m",
        threadId,
        text: "Hello",
        deliveryIntent: intent,
        dispatchMode: { type },
        createdBy: "user",
        creationSource: "mobile",
      },
    ]);
  },
);

it.each([
  ["a missing thread", setup(null)],
  ["a deleted thread", setup({ deletedAt: "now" })],
  ["an archived thread", setup({ archivedAt: "now" })],
  ["a thread without full access", setup({ runtimeMode: "approval-required" })],
  ["a thread in plan mode", setup({ interactionMode: "plan" })],
  ["a revoked session", setup({}, Effect.succeed(false))],
])("sends nothing for %s", async (_name, { commands, send }) => {
  expect(await send({ messageId: "m", text: "Hello", mode: "auto" })).toBe("failed");
  expect(commands).toEqual([]);
});

it("separates a refused send from one whose outcome is unknown", async () => {
  const message = { messageId: "m", text: "Hello", mode: "auto" } as const;
  const refused = setup({}, undefined, OrchestratorCommandRejectedError);
  expect(await refused.send(message)).toBe("failed");
  const lost = setup({}, undefined, OrchestratorDispatchError);
  expect(await lost.send(message)).toBe("unconfirmed");
});
