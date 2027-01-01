import { expect, it } from "@effect/vitest";
import {
  CommandId,
  EnvironmentId,
  MessageId,
  ProjectId,
  ProviderTurnId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ServerCommand } from "@t3tools/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as ProviderContinuationRequests from "@t3tools/provider-core/server/ProviderContinuationRequests";
import { checkpointWorkspace } from "@t3tools/provider-testing/replayWorkspace";
import * as McpSchema from "effect/ai/McpSchema";
import * as McpServer from "effect/ai/McpServer";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as TestClock from "effect/testing/TestClock";

import * as McpToolkitSupport from "../../testkit/McpToolkitSupport.ts";
import * as ServerConfig from "../config.ts";
import * as McpHttpServer from "../mcp/McpHttpServer.ts";
import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import { callbackStore } from "../speech/callbackStore.ts";
import { callbackHandoff } from "../speech/voiceCallbacks.ts";
import { CodexProviderCapabilities } from "./Adapters/CodexAdapterSupport.ts";
import * as EffectWorker from "./EffectWorker.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ProviderRuntimeRecovery from "./ProviderRuntimeRecoveryService.ts";
import * as VoiceCallbackReactor from "./VoiceCallbackReactor.ts";

const instanceId = ProviderInstanceId.make("codex");
const driver = ProviderDriverKind.make("codex");
const modelSelection = { instanceId, model: "test-model" };
const threadId = ThreadId.make("thread:handoff");
const client = McpSchema.McpServerClient.of({
  clientId: 1,
  protocolVersion: "2025-06-18",
  clientCapabilities: {},
  clientInfo: { name: "handoff", version: "1" },
  initializePayload: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "handoff", version: "1" },
  },
  getClient: Effect.die("unused"),
});

type DeliveryIntent = Extract<
  OrchestrationV2ServerCommand,
  { type: "message.dispatch" }
>["deliveryIntent"];

const scenario = <E>(
  body: (t: Effect.Success<ReturnType<typeof setup>>) => Effect.Effect<void, E, never>,
  settings?: Parameters<typeof McpToolkitSupport.makeMcpTestBaseLayer>[0],
) =>
  Effect.gen(function* () {
    const cwd = yield* checkpointWorkspace("voice-handoff");
    const turns: Array<McpToolkitSupport.ScriptedStartedTurn> = [];
    const steers: Array<string> = [];
    const adapter = McpToolkitSupport.makeScriptedProviderAdapter({
      instanceId,
      driver,
      model: modelSelection.model,
      cwd,
      capabilities: CodexProviderCapabilities,
      turns,
      onInterrupt: (input) =>
        Effect.suspend(() => {
          const started = turns.find(
            ({ turn }) => `provider-turn:${turn.attemptId}` === input.providerTurnId,
          )!;
          return Queue.offer(started.events, terminal(started, "interrupted")).pipe(Effect.asVoid);
        }),
    });
    const base = McpToolkitSupport.makeMcpTestBaseLayer({
      name: "voice-handoff",
      prefix: "t3-voice-handoff-",
      adapterRegistry: ProviderAdapterRegistry.layerSingle({
        ...adapter,
        openSession: (input) =>
          adapter.openSession(input).pipe(
            Effect.map((session) => ({
              ...session,
              reportsSteerAcceptance: true,
              steerTurn: ({ message, threadId }) =>
                Effect.suspend(() => {
                  steers.push(message.text);
                  const { events, turn } = turns.at(-1)!;
                  return Queue.offer(events, {
                    type: "steer.updated",
                    driver,
                    threadId,
                    runId: turn.runId,
                    messageId: message.messageId,
                    status: "completed",
                  }).pipe(Effect.asVoid);
                }),
            })),
          ),
      }),
      ...settings,
    });
    const layer = McpHttpServer.layerCallbackToolkit.pipe(
      Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
      Layer.provideMerge(base),
      Layer.provide(
        Layer.succeed(ProviderContinuationRequests.ProviderContinuationRequests, {
          offer: () => Effect.void,
          take: Effect.never,
        }),
      ),
    );
    yield* setup(turns, steers, cwd).pipe(Effect.flatMap(body), Effect.provide(layer));
  }).pipe(Effect.scoped);

const terminal = (
  { turn }: McpToolkitSupport.ScriptedStartedTurn,
  status: "completed" | "interrupted",
): ProviderAdapter.ProviderAdapterEvent => ({
  type: "turn.terminal",
  driver,
  providerThreadId: turn.providerThread.id,
  providerTurnId: ProviderTurnId.make(`provider-turn:${turn.attemptId}`),
  runOrdinal: turn.runOrdinal,
  status,
  failure: null,
  threadDisposition: "reusable",
});

const settle = Effect.gen(function* () {
  for (let turn = 0; turn < 50; turn++) yield* TestClock.adjust("100 millis");
});

const setup = Effect.fnUntraced(function* (
  turns: Array<McpToolkitSupport.ScriptedStartedTurn>,
  steers: Array<string>,
  cwd: string,
) {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
  const server = yield* McpServer.McpServer;
  const recovery = yield* ProviderRuntimeRecovery.ProviderRuntimeRecoveryService;
  const { stateDir } = yield* ServerConfig.ServerConfig;
  const store = callbackStore(stateDir + "/voice-callbacks");
  yield* Layer.build(VoiceCallbackReactor.layer);
  yield* orchestrator.dispatch({
    type: "thread.create",
    commandId: CommandId.make("create"),
    threadId,
    projectId: ProjectId.make("project:handoff"),
    title: "Handoff",
    modelSelection,
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: cwd,
    createdBy: "user",
    creationSource: "web",
  });
  let seq = 0;
  const pump = Effect.gen(function* () {
    for (let pass = 0; pass < 6; pass++) {
      yield* worker.drain();
      yield* settle;
    }
  });
  const runs = orchestrator.getThreadProjection(threadId).pipe(Effect.map(({ runs }) => runs));
  return {
    turns,
    steers,
    store,
    pump,
    runs,
    statuses: runs.pipe(Effect.map((all) => all.map(({ status }) => status))),
    send: Effect.fnUntraced(function* (text: string, deliveryIntent: DeliveryIntent = "auto") {
      seq += 1;
      yield* orchestrator.dispatch({
        type: "message.dispatch",
        commandId: CommandId.make(`send:${seq}`),
        threadId,
        messageId: MessageId.make(`message:${seq}`),
        text,
        attachments: [],
        createdBy: "user",
        creationSource: "web",
        deliveryIntent,
        ...(deliveryIntent === "queue_only" ? { explicitQueue: true } : {}),
        dispatchMode: {
          type: deliveryIntent === "queue_only" ? "queue_after_active" : "start_immediately",
        },
      });
      yield* pump;
    }),
    /** The agent's own t3_callback call, bound by the real handler to the live run. */
    schedule: (when = "done") =>
      server
        .callTool({ name: "t3_callback", arguments: { action: "schedule", when, reason: "Done" } })
        .pipe(
          Effect.provideService(McpInvocationContext.McpInvocationContext, {
            environmentId: EnvironmentId.make("env-local"),
            requestNamespace: "handoff",
            thread: { threadId, providerSessionId: "handoff", providerInstanceId: instanceId },
            client: undefined,
            issuedAt: 0,
            capabilities: new Set(["orchestration"] as const),
          }),
          Effect.provideService(McpSchema.McpServerClient, client),
          Effect.tap((result) =>
            Effect.sync(() => expect(result.isError, JSON.stringify(result)).not.toBe(true)),
          ),
        ),
    finish: Effect.fnUntraced(function* (text: string) {
      const started = turns.at(-1)!;
      const now = yield* DateTime.now;
      const { turn } = started;
      const messageId = MessageId.make(`answer:${turn.attemptId}`);
      const scope = { threadId, runId: turn.runId, nodeId: turn.rootNodeId };
      yield* Queue.offerAll(started.events, [
        {
          type: "turn_item.updated",
          driver,
          turnItem: {
            id: TurnItemId.make(`item:${messageId}`),
            ...scope,
            providerThreadId: turn.providerThread.id,
            providerTurnId: ProviderTurnId.make(`provider-turn:${turn.attemptId}`),
            nativeItemRef: null,
            parentItemId: null,
            ordinal: turn.runOrdinal * 100 + 50,
            type: "assistant_message",
            status: "completed",
            title: null,
            messageId,
            text,
            streaming: false,
            startedAt: now,
            completedAt: now,
            updatedAt: now,
          },
        },
        terminal(started, "completed"),
      ]);
      yield* pump;
    }),
    stop: Effect.gen(function* () {
      const active = (yield* runs).findLast(({ status }) => status === "running")!;
      yield* orchestrator.dispatch({
        type: "run.interrupt",
        commandId: CommandId.make("stop"),
        threadId,
        runId: active.id,
      });
      yield* pump;
    }),
    restartServer: recovery.reconcile("startup").pipe(Effect.andThen(pump)),
  };
});

const handoff = callbackHandoff("Fix the grip", "done");

it.effect.each([
  { path: "started", earlier: false, intent: "auto", statuses: ["running"] },
  { path: "queued", earlier: true, intent: "queue_only", statuses: ["running", "queued"] },
  { path: "steered", earlier: true, intent: "steer_only", statuses: ["running"] },
] as const)("a $path handoff readies its callback once, with its own answer", (given) =>
  scenario((t) =>
    Effect.gen(function* () {
      if (given.earlier) yield* t.send("Earlier work");
      yield* t.send(handoff, given.intent);
      expect(yield* t.statuses).toEqual(given.statuses);
      if (given.path === "queued") yield* t.finish("Earlier answer.");
      expect([...t.steers, t.turns.at(-1)?.turn.message.text]).toContain(handoff);
      yield* t.schedule();
      yield* t.pump;
      expect(t.store.due()).toEqual([]);

      yield* t.finish("The grip is fixed.");
      const ready = t.store.due();
      expect(ready.map(({ summary }) => summary)).toEqual(["The grip is fixed."]);
      expect(t.store.claim(ready[0]!.id, "phone")).toBe(true);
      yield* t.send("Unrelated");
      yield* t.finish("Unrelated answer.");
      expect(t.store.due()).toEqual([]);
    }),
  ),
);

it.effect.each([
  { cut: "a message that restarts the turn", statuses: ["running"] },
  { cut: "a server restart", statuses: ["cancelled", "running"] },
])("a handoff's callback outlives $cut", ({ cut, statuses }) =>
  scenario(
    (t) =>
      Effect.gen(function* () {
        yield* t.send(handoff);
        yield* t.schedule();
        yield* cut === "a server restart"
          ? t.restartServer
          : t.send("Also keep the animation", "restart");
        expect(yield* t.statuses).toEqual(statuses);
        expect(t.turns).toHaveLength(2);
        expect(t.store.due()).toEqual([]);
        yield* t.finish("Fixed after the restart.");
        expect(t.store.due().map(({ summary }) => summary)).toEqual(["Fixed after the restart."]);
      }),
    { settings: { continueThreadsAfterServerUpdate: true } },
  ),
);

it.effect("Stop on an accepted handoff does not ring", () =>
  scenario((t) =>
    Effect.gen(function* () {
      yield* t.send(handoff);
      yield* t.schedule();
      yield* t.stop;
      expect(yield* t.statuses).toEqual(["interrupted"]);
      expect(t.store.due()).toEqual([]);
      expect(t.store.bound()).toEqual([]);
    }),
  ),
);
