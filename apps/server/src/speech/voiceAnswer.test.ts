import { expect, it } from "@effect/vitest";
import { RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2RuntimeRequest,
  OrchestrationV2UserInputQuestion,
} from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";
import {
  OrchestratorDispatchError,
  type OrchestratorV2Shape,
} from "../orchestration-v2/Orchestrator.ts";
import { makeVoiceAnswerer } from "./voiceAnswer.ts";

const threadId = ThreadId.make("active");
const requestId = RuntimeRequestId.make("request-1");
type Command = Parameters<OrchestratorV2Shape["dispatch"]>[0];

const choice: OrchestrationV2UserInputQuestion = {
  id: "0",
  header: "Question",
  question: "Which branch?",
  options: [
    { label: "Main", description: "Default", value: "refs/main" },
    { label: "Daily", description: "Patched" },
  ],
};
const free: OrchestrationV2UserInputQuestion = {
  id: "1",
  header: "Question",
  question: "What name?",
  options: [],
};

function setup({
  questions = [choice],
  responseMode = "message",
  request = {},
  shell = {},
  dispatch = "accept",
}: {
  questions?: ReadonlyArray<OrchestrationV2UserInputQuestion>;
  responseMode?: "message" | null;
  request?: Partial<Pick<OrchestrationV2RuntimeRequest, "kind" | "status" | "responseCapability">>;
  shell?: object | null;
  dispatch?: "accept" | "refuse" | "lost";
} = {}) {
  const commands: Command[] = [];
  const state = {
    kind: "user_input",
    status: "pending",
    responseCapability: { type: "message" },
    ...request,
  };
  const answer = makeVoiceAnswerer(
    {
      // Like the orchestrator, only a pending request accepts an answer.
      dispatch: (command) =>
        Effect.suspend(() => {
          const refused = state.status !== "pending" || dispatch === "refuse";
          if (!refused) {
            state.status = "resolved";
            commands.push(command);
          }
          return refused || dispatch === "lost"
            ? Effect.fail(
                new OrchestratorDispatchError({
                  commandId: command.commandId,
                  commandType: command.type,
                }),
              )
            : Effect.succeed({ sequence: 1, storedEvents: [] } as never);
        }),
    },
    {
      getThreadShell: () =>
        Effect.succeed(
          shell &&
            ({
              id: threadId,
              deletedAt: null,
              runtimeMode: "full-access",
              interactionMode: "default",
              ...shell,
            } as never),
        ),
      getRuntimeResponseContext: (thread, id) =>
        Effect.sync(
          () =>
            (thread === threadId && id === requestId
              ? {
                  request: { ...state },
                  item: { type: "user_input_request", responseMode, questions },
                }
              : {}) as never,
        ),
    },
    threadId,
    "mobile",
  );
  return { answer, commands };
}
const say = (answer: string | string[], questionId = "0") => ({
  requestId,
  answers: [{ questionId, answer }],
});

it("sends a spoken choice and free text as the question card does", async () => {
  const { answer, commands } = setup({ questions: [choice, free] });
  const answers = [
    { questionId: "0", answer: " main " },
    { questionId: "1", answer: " Unified voice " },
  ];
  expect(await answer({ requestId, answers })).toBe("answered");
  expect(commands).toEqual([
    {
      type: "runtime-request.respond",
      commandId: expect.stringMatching(/^voice-answer:/),
      threadId,
      requestId,
      answers: { "0": "refs/main", "1": "Unified voice" },
      createdBy: "user",
      creationSource: "mobile",
    },
  ]);
});

it("sends one of two simultaneous answers", async () => {
  const { answer, commands } = setup();
  const results = await Promise.all([answer(say("Main")), answer(say("Daily"))]);
  expect(results.toSorted()).toEqual(["answered", "changed"]);
  expect(commands).toHaveLength(1);
});

const multi = { ...choice, multiSelect: true, minSelections: 2, required: true };
it.each([
  ["an unknown question", [choice], say("Main", "9")],
  ["an unanswered question", [choice, free], say("Main")],
  [
    "a repeated question",
    [choice],
    { requestId, answers: [...say("Main").answers, ...say("Daily").answers] },
  ],
  ["a blank answer", [free], say("  ", "1")],
  ["two picks for one choice", [choice], say(["Main", "Daily"])],
  ["text where only options are allowed", [{ ...choice, allowCustomAnswer: false }], say("Other")],
  ["too few selections", [multi], say(["Main"])],
  ["text in place of required selections", [multi], say("Other")],
  ["an oversized answer", [free], say("a".repeat(8001), "1")],
])("keeps the question open for %s", async (_name, questions, input) => {
  const { answer, commands } = setup({ questions });
  expect(await answer(input)).toBe("invalid");
  expect(commands).toEqual([]);
});

it("accepts several selections and a skipped optional question", async () => {
  const { answer, commands } = setup({ questions: [multi, { ...free, required: false }] });
  expect(await answer(say(["Main", "Daily"]))).toBe("answered");
  expect(commands).toMatchObject([{ answers: { "0": ["refs/main", "Daily"] } }]);
});

it.each([
  ["an approval", { request: { kind: "command" } }, "denied"],
  [
    "a prompt that can no longer be answered",
    { request: { responseCapability: { type: "not_resumable", reason: "" } } },
    "denied",
  ],
  ["a recovered blocking prompt", { responseMode: null }, "denied"],
  [
    "a request for a password",
    { questions: [{ ...free, id: "0", question: "What is your database password?" }] },
    "denied",
  ],
  ["a question already answered on screen", { request: { status: "resolved" } }, "changed"],
  ["a dismissed question", { request: { status: "cancelled" } }, "changed"],
  ["a thread that lost full access", { shell: { runtimeMode: "approval-required" } }, "denied"],
  ["a thread in plan mode", { shell: { interactionMode: "plan" } }, "denied"],
  ["a missing thread", { shell: null }, "denied"],
] as const)("sends nothing for %s", async (_name, options, expected) => {
  const { answer, commands } = setup(options);
  expect(await answer(say("Main"))).toBe(expected);
  expect(commands).toEqual([]);
});

it("does not find a question from another thread", async () => {
  const { answer, commands } = setup();
  expect(await answer({ ...say("Main"), requestId: "other-thread-request" })).toBe("changed");
  expect(commands).toEqual([]);
});

it("reads the question again when dispatch fails", async () => {
  expect(await setup({ dispatch: "refuse" }).answer(say("Main"))).toBe("denied");
  expect(await setup({ dispatch: "lost" }).answer(say("Main"))).toBe("changed");
});
