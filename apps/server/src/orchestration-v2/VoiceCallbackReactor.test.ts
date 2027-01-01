import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  EventId,
  MessageId,
  NodeId,
  ProviderSessionId,
  ProviderThreadId,
  RunId,
  RuntimeRequestId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2DomainEvent,
  OrchestrationV2Run,
} from "@t3tools/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";

import {
  makeMessage,
  makeProviderSession,
  makeProviderThread,
  makeRun,
  makeThread,
  makeTurnItem,
  messageUpdatedEvent,
  providerThreadUpdatedEvent,
  runEvent,
  threadCreatedEvent,
  turnItemUpdatedEvent,
} from "../../testkit/PersistenceFixtures.ts";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";
import * as ServerConfig from "../config.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ServerSettings from "../serverSettings.ts";
import { callbackStore, type CallbackCommand } from "../speech/callbackStore.ts";
import { CodexProviderCapabilities } from "./Adapters/CodexAdapterSupport.ts";
import * as CommandReceiptStore from "./CommandReceiptStore.ts";
import * as EventSink from "./EventSink.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";
import * as VoiceCallbackReactor from "./VoiceCallbackReactor.ts";

const driver = ProviderDriverKind.make("codex");
const layerDatabase = SqlitePersistence.layerMemory;
const layerCore = Layer.mergeAll(
  ProviderReplayHarness.layerWithRegistry(
    { name: "voice-callbacks" },
    ProviderAdapterRegistry.layerFromAdapters([
      {
        instanceId: ProviderInstanceId.make("codex"),
        driver,
        getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
        planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
        openSession: () => Effect.die("no provider turns"),
      },
    ]),
    { databaseLayer: layerDatabase, runEffectWorker: false },
  ),
  CommandReceiptStore.layer.pipe(Layer.provide(layerDatabase)),
  ServerSettings.layerTest(),
);
const layerTest = Layer.fresh(ThreadManagementService.layerWithLegacyImporter).pipe(
  Layer.provideMerge(layerCore),
  Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "t3-voice-callbacks-" })),
  Layer.provideMerge(NodeCrypto.layer),
  Layer.provideMerge(NodeServices.layer),
);

const setup = Effect.gen(function* () {
  const sink = yield* EventSink.EventSinkV2;
  const { stateDir } = yield* ServerConfig.ServerConfig;
  const now = yield* DateTime.now;
  const thread = makeThread(ThreadId.make("thread:callbacks"), now);
  const session = makeProviderSession(ProviderSessionId.make("session"), now);
  const providerThreadId = ProviderThreadId.make("provider-thread");
  const run = makeRun(thread.id, RunId.make("run"), now, {
    providerThreadId,
    status: "running",
    completedAt: null,
  });
  const store = callbackStore(stateDir + "/voice-callbacks");
  const write = (...events: ReadonlyArray<OrchestrationV2DomainEvent>) => sink.write({ events });
  const started = (of: OrchestrationV2Run, wake = false) => [
    runEvent(`created:${of.id}`, "run.created", of),
    messageUpdatedEvent(
      `message:${of.id}`,
      makeMessage(thread.id, of.userMessageId, now, {
        role: "user",
        runId: of.id,
        ...(wake
          ? {
              notification: {
                source: { kind: "background_task" as const },
                outcome: "completed" as const,
                summary: "Finished",
              },
            }
          : {}),
      }),
    ),
  ];
  const ended = (of: OrchestrationV2Run, status: OrchestrationV2Run["status"], text?: string) => [
    ...(text === undefined
      ? []
      : [
          turnItemUpdatedEvent(
            `reply:${of.id}`,
            makeTurnItem(thread.id, TurnItemId.make(`reply:${of.id}`), now, {
              type: "assistant_message",
              messageId: MessageId.make(`answer:${of.id}`),
              runId: of.id,
              text,
              streaming: false,
            }),
          ),
        ]),
    runEvent(`ended:${of.id}`, "run.updated", { ...of, status, completedAt: now }),
  ];
  const roster = (id: string, pending: boolean) =>
    providerThreadUpdatedEvent(
      id,
      makeProviderThread(thread.id, providerThreadId, now, {
        providerSessionId: session.id,
        nativeThreadRef: { driver, nativeId: "native", strength: "strong" },
        pendingBackgroundTasks: pending
          ? [{ taskId: "child", kind: "subagent", runId: run.id }]
          : [],
      }),
    );
  yield* write(
    threadCreatedEvent("thread", thread),
    {
      id: EventId.make("session"),
      type: "provider-session.attached",
      threadId: thread.id,
      driver,
      providerInstanceId: session.providerInstanceId,
      occurredAt: now,
      payload: session,
    },
    ...started(run),
  );
  return {
    now,
    thread,
    providerThreadId,
    run,
    store,
    write,
    started,
    ended,
    roster,
    schedule: (when: NonNullable<CallbackCommand["when"]>, runId: string = run.id) =>
      store.command(thread.id, {
        action: "schedule",
        when,
        runId,
        ...(when === "still_running" ? { seconds: 600 } : {}),
      }),
    summaries: () => store.due().map(({ summary }) => summary),
  };
});

// Lets forked reads reach the in-memory database and finish.
const settle = Effect.gen(function* () {
  for (let turn = 0; turn < 50; turn++) {
    yield* TestClock.adjust("100 millis");
  }
});

it.effect("calls once the run's subagent and the turn it wakes have finished", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    t.schedule("done");
    t.schedule("still_running");
    yield* Layer.build(VoiceCallbackReactor.layer);
    yield* settle;

    yield* t.write(t.roster("busy", true), ...t.ended(t.run, "completed", "Waiting on a helper."));
    yield* settle;
    expect(t.summaries()).toEqual([]);
    expect(t.store.bound()).toHaveLength(2);

    const wake = makeRun(t.thread.id, RunId.make("wake"), t.now, {
      ordinal: 2,
      providerThreadId: t.providerThreadId,
      status: "running",
      completedAt: null,
    });
    yield* t.write(...t.started(wake, true), t.roster("idle", false));
    yield* settle;
    expect(t.summaries()).toEqual([]);

    yield* t.write(...t.ended(wake, "completed", "The fix is ready."));
    yield* settle;
    expect(t.summaries()).toEqual(["The fix is ready."]);
    expect(t.store.bound()).toEqual([]);
  }).pipe(Effect.provide(layerTest), Effect.scoped),
);

it.effect("reports a run that ended before the server started, not a later message's run", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    t.schedule("done");
    const later = makeRun(t.thread.id, RunId.make("later"), t.now, {
      ordinal: 2,
      providerThreadId: t.providerThreadId,
      status: "running",
      completedAt: null,
    });
    yield* t.write(...t.ended(t.run, "completed", "First answer."), ...t.started(later));
    t.schedule("done", later.id);
    yield* Layer.build(VoiceCallbackReactor.layer);
    yield* settle;
    expect(t.summaries()).toEqual(["First answer."]);
    expect(t.store.bound().map(({ runId }) => runId)).toEqual([later.id]);
  }).pipe(Effect.provide(layerTest), Effect.scoped),
);

it.effect.each([
  { label: "a failed run rings", stop: false, summaries: ["Run failed. Out of credit."] },
  { label: "a run the user stopped does not ring", stop: true, summaries: [] },
])("$label", ({ stop, summaries }) =>
  Effect.gen(function* () {
    const t = yield* setup;
    t.schedule("done_or_blocked");
    yield* Layer.build(VoiceCallbackReactor.layer);
    const base = { runId: t.run.id, nodeId: t.run.rootNodeId };
    yield* t.write(
      turnItemUpdatedEvent(
        "ending",
        makeTurnItem(
          t.thread.id,
          TurnItemId.make("ending"),
          t.now,
          stop
            ? { ...base, type: "run_interrupt_request", message: "Stopped" }
            : {
                ...base,
                type: "error",
                status: "failed",
                failure: {
                  class: "unknown",
                  message: "Out of credit.",
                  code: null,
                  retryable: null,
                },
              },
        ),
      ),
      ...t.ended(t.run, stop ? "interrupted" : "failed"),
    );
    yield* settle;
    expect(t.summaries()).toEqual(summaries);
    expect(t.store.bound()).toEqual([]);
  }).pipe(Effect.provide(layerTest), Effect.scoped),
);

it.effect("rings for a question that stays open, not for one answered at once", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    t.schedule("blocked");
    yield* Layer.build(VoiceCallbackReactor.layer);
    yield* settle;
    const request = (id: string, status: "pending" | "resolved") =>
      ({
        id: EventId.make(`${id}:${status}`),
        type: "runtime-request.updated",
        threadId: t.thread.id,
        runId: t.run.id,
        occurredAt: t.now,
        payload: {
          id: RuntimeRequestId.make(id),
          nodeId: t.run.rootNodeId ?? NodeId.make("root"),
          providerTurnId: null,
          nativeRequestRef: null,
          kind: "user_input",
          status,
          responseCapability: {
            type: "live",
            providerSessionId: ProviderSessionId.make("session"),
          },
          createdAt: t.now,
          resolvedAt: status === "pending" ? null : t.now,
        },
      }) satisfies OrchestrationV2DomainEvent;
    const question = (id: string) =>
      turnItemUpdatedEvent(
        `item:${id}`,
        makeTurnItem(t.thread.id, TurnItemId.make(`item:${id}`), t.now, {
          type: "user_input_request",
          status: "waiting",
          runId: t.run.id,
          requestId: RuntimeRequestId.make(id),
          questions: [{ id: "q", header: "Database", question: "Which database?", options: [] }],
        }),
      );

    yield* t.write(question("quick"), request("quick", "pending"));
    yield* t.write(request("quick", "resolved"));
    yield* settle;
    expect(t.summaries()).toEqual([]);

    yield* t.write(question("open"), request("open", "pending"));
    yield* settle;
    expect(t.summaries()).toEqual(["Has a question: Which database?"]);
  }).pipe(Effect.provide(layerTest), Effect.scoped),
);

it.effect("rings for a subagent's approval, not for a question its parent answers", () =>
  Effect.gen(function* () {
    const t = yield* setup;
    t.schedule("blocked");
    const child = makeThread(ThreadId.make("thread:child"), t.now, {
      createdBy: "agent",
      creationSource: "mcp",
      lineage: {
        parentThreadId: t.thread.id,
        relationshipToParent: "subagent",
        rootThreadId: t.thread.id,
      },
    });
    const taskId = NodeId.make("task");
    const childRun = makeRun(child.id, RunId.make("child-run"), t.now, {
      status: "running",
      completedAt: null,
    });
    yield* t.write(
      threadCreatedEvent("child", child),
      {
        id: EventId.make("task"),
        type: "subagent.updated",
        threadId: t.thread.id,
        runId: t.run.id,
        occurredAt: t.now,
        payload: {
          id: taskId,
          threadId: t.thread.id,
          runId: t.run.id,
          parentNodeId: NodeId.make("root"),
          origin: "app_owned",
          createdBy: "agent",
          driver,
          providerInstanceId: t.run.providerInstanceId,
          providerThreadId: null,
          childThreadId: child.id,
          nativeTaskRef: null,
          prompt: "Help",
          title: null,
          model: null,
          status: "running",
          result: null,
          startedAt: t.now,
          completedAt: null,
          updatedAt: t.now,
        },
      },
      runEvent("child-run", "run.created", childRun),
    );
    yield* Layer.build(VoiceCallbackReactor.layer);
    yield* settle;
    const ask = (kind: "user_input" | "command") =>
      t.write({
        id: EventId.make(kind),
        type: "runtime-request.updated",
        threadId: child.id,
        runId: childRun.id,
        occurredAt: t.now,
        payload: {
          id: RuntimeRequestId.make(kind),
          nodeId: NodeId.make("child-root"),
          providerTurnId: null,
          nativeRequestRef: null,
          kind,
          status: "pending",
          responseCapability: {
            type: "live",
            providerSessionId: ProviderSessionId.make("session"),
          },
          createdAt: t.now,
          resolvedAt: null,
        },
      });
    yield* ask("user_input");
    yield* settle;
    expect(t.summaries()).toEqual([]);
    yield* ask("command");
    yield* settle;
    expect(t.summaries()).toEqual(["Needs you before it can continue."]);
  }).pipe(Effect.provide(layerTest), Effect.scoped),
);

it.effect(
  "calls once about an unanswered message question, with no prior callback or exposed text",
  () =>
    Effect.gen(function* () {
      const t = yield* setup;
      yield* Layer.build(VoiceCallbackReactor.layer);
      yield* settle;
      const request = (id: string, status: "pending" | "resolved") =>
        ({
          id: EventId.make(id + status),
          type: "runtime-request.updated",
          threadId: t.thread.id,
          runId: t.run.id,
          occurredAt: t.now,
          payload: {
            id: RuntimeRequestId.make(id),
            nodeId: t.run.rootNodeId ?? NodeId.make("root"),
            providerTurnId: null,
            nativeRequestRef: null,
            kind: "user_input",
            status,
            responseCapability: { type: "message" },
            createdAt: t.now,
            resolvedAt: status === "pending" ? null : t.now,
          },
        }) satisfies OrchestrationV2DomainEvent;
      const question = (id: string, text = "Which database?") => [
        turnItemUpdatedEvent(
          "item:" + id,
          makeTurnItem(t.thread.id, TurnItemId.make("item:" + id), t.now, {
            type: "user_input_request",
            status: "waiting",
            runId: t.run.id,
            responseMode: "message",
            requestId: RuntimeRequestId.make(id),
            questions: [{ id: "q", header: "Database", question: text, options: [] }],
          }),
        ),
        request(id, "pending"),
      ];
      yield* t.write(...question("quick"), ...question("secret", "Please enter your password"));
      yield* settle;
      yield* t.write(request("quick", "resolved"), ...question("open"));
      yield* settle;
      yield* TestClock.adjust("50 seconds");
      expect(t.store.due()).toEqual([]);
      yield* TestClock.adjust("6 seconds");
      yield* settle;
      expect(t.store.due()).toEqual([
        {
          id: expect.any(String),
          threadId: t.thread.id,
          reason: "T3 Code has a question",
          summary: "",
        },
      ]);
      yield* t.write(request("open", "resolved"));
      yield* settle;
      expect(t.store.due()).toEqual([]);
    }).pipe(Effect.provide(layerTest), Effect.scoped),
);
