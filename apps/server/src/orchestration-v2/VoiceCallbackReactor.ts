import { type NodeId, RunId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  isProviderNativeSubagentThread,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { graphemePrefix } from "@t3tools/shared/graphemes";
import { latestRootProviderFailure } from "@t3tools/shared/orchestrationV2ThreadError";
import * as Effect from "effect/Effect";
import * as FiberMap from "effect/FiberMap";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import { forkParked } from "../serverActivation.ts";
import { asksForSecret } from "../speech/voiceQuestions.ts";
import { callbackStore } from "../speech/callbackStore.ts";
import { neverStarted, runOutcome } from "./RestartBackgroundNote.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";

class VoiceCallbackStoreError extends Schema.TaggedError<VoiceCallbackStoreError>()(
  "VoiceCallbackStoreError",
  { cause: Schema.Defect() },
) {
  override get message(): string {
    return "The voice callback store could not be read or written.";
  }
}

const RUN_WAIT_MS = 24 * 60 * 60 * 1_000;
const SUMMARY_MAX_CHARS = 2_000;

/** Something only the user can answer. `requestId` is a runtime request, or the item of a card. */
interface Blocker {
  readonly threadId: ThreadId;
  readonly runId: RunId | null;
  readonly nodeId: NodeId | null;
  readonly request:
    | { readonly type: "runtime"; readonly id: RuntimeRequestId }
    | { readonly type: "card"; readonly id: OrchestrationV2TurnItem["id"] }
    | { readonly type: "background"; readonly id: string };
  /** A subagent's questions go to the agent that started it, not to the user. */
  readonly agentAnswers: boolean;
}

function blockersOf(event: OrchestrationV2DomainEvent): ReadonlyArray<Blocker> {
  const { threadId } = event;
  switch (event.type) {
    case "runtime-request.updated": {
      const { id, kind, nodeId, status, responseCapability } = event.payload;
      // The run works on past a question answered by message.
      if (status !== "pending" || kind === "auth_refresh" || responseCapability.type !== "live")
        return [];
      return [
        {
          threadId,
          runId: event.runId ?? null,
          nodeId,
          request: { type: "runtime", id },
          agentAnswers: kind === "user_input",
        },
      ];
    }
    case "turn-item.updated": {
      const item = event.payload;
      return (item.type === "secret_request" && item.secretStatus === "pending") ||
        (item.type === "link_request" && item.linkStatus === "pending")
        ? [
            {
              threadId,
              runId: item.runId,
              nodeId: item.nodeId,
              request: { type: "card", id: item.id },
              agentAnswers: false,
            },
          ]
        : [];
    }
    case "provider-thread.updated":
      return (event.payload.pendingBackgroundTasks ?? []).flatMap((task) =>
        task.needsUserAction === true
          ? [
              {
                threadId,
                runId: task.runId ?? null,
                nodeId: null,
                request: { type: "background" as const, id: task.taskId },
                agentAnswers: false,
              },
            ]
          : [],
      );
    default:
      return [];
  }
}

function blockerSummary(item: OrchestrationV2TurnItem | undefined): string {
  switch (item?.type) {
    case "approval_request":
      return `Needs your approval: ${item.prompt ?? item.reason ?? item.requestKind}`;
    case "user_input_request":
      return `Has a question: ${item.questions.map(({ question }) => question).join(" ")}`;
    case "secret_request":
      return `Needs a private value from you: ${item.label}. ${item.reason}`;
    case "link_request":
      return `Needs you to link a machine: ${item.reason}`;
    default:
      return "Needs you before it can continue.";
  }
}

const make = Effect.gen(function* () {
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const { stateDir } = yield* ServerConfig.ServerConfig;
  const waits = yield* FiberMap.make<string>();
  const checks = yield* FiberMap.make<string>();

  const withStore = <A>(use: (store: ReturnType<typeof callbackStore>) => A) =>
    Effect.try({
      try: () => use(callbackStore(stateDir + "/voice-callbacks")),
      catch: (cause) => new VoiceCallbackStoreError({ cause }),
    });
  const signal = (
    threadId: string,
    runId: string,
    kind: "done" | "blocked" | "failed",
    summary: string,
  ) =>
    withStore((store) =>
      store.signal(threadId, runId, kind, graphemePrefix(summary.trim(), SUMMARY_MAX_CHARS)),
    );

  /** Waits for the run, its subagents and the turns they wake, then reports how it all ended. */
  const reportEnd = Effect.fn("VoiceCallbackReactor.reportEnd")(function* (
    threadId: ThreadId,
    runId: RunId,
  ) {
    const thread = yield* threads.getThreadShell(threadId);
    if (thread === null) return;
    const result = yield* threads.waitForThread({
      projectId: thread.projectId,
      threadId,
      runId,
      untilDelegatedWorkSettled: true,
      timeoutMs: RUN_WAIT_MS,
    });
    const run = result.resultRun ?? result.run;
    if (result.timedOut || run === null) return;
    const { turnItems } = yield* threads.getThreadRecords(threadId, ["turnItems"], {
      turnItemRunIds: [run.id],
      turnItemTypes: ["assistant_message", "error", "run_interrupt_request"],
    });
    const status = runOutcome(run);
    if (status === "completed") {
      const answer = turnItems
        .filter((item) => item.type === "assistant_message")
        .toSorted((left, right) => left.ordinal - right.ordinal)
        .findLast((item) => item.delivery !== "async" && item.text.trim() !== "");
      yield* signal(threadId, runId, "done", answer?.text ?? "Finished without a written answer.");
      return;
    }
    const stopped =
      neverStarted(run) ||
      turnItems.some(
        (item) => item.type === "run_interrupt_request" && item.status !== "cancelled",
      );
    if (status !== "failed" && stopped) {
      // The phone must not ring because the user pressed Stop.
      yield* withStore((store) => {
        for (const call of store.bound()) {
          if (call.threadId === threadId && call.runId === runId)
            store.command(threadId, { action: "cancel", id: call.id });
        }
      });
      return;
    }
    const failure = latestRootProviderFailure(run, turnItems);
    yield* signal(
      threadId,
      runId,
      "failed",
      failure?.message ?? "The run stopped before it finished.",
    );
  });

  const reportBlocker = Effect.fn("VoiceCallbackReactor.reportBlocker")(function* (
    blocker: Blocker,
  ) {
    // Skips requests that a policy or another agent answers at once.
    yield* Effect.sleep("2 seconds");
    const { request } = blocker;
    const records = yield* threads.getThreadRecords(
      blocker.threadId,
      ["runtimeRequests", "nodes", "turnItems", "providerThreads"],
      {
        runtimeRequestStatuses: ["pending"],
        nodeIds: blocker.nodeId === null ? [] : [blocker.nodeId],
        providerThreadsWithPendingBackgroundTasksOnly: true,
        ...(request.type === "card"
          ? { turnItemId: request.id }
          : { turnItemRequestIds: request.type === "runtime" ? [request.id] : [] }),
      },
    );
    const item = records.turnItems[0];
    const waiting =
      request.type === "runtime"
        ? records.runtimeRequests.some(({ id }) => id === request.id)
        : request.type === "card"
          ? (item?.type === "secret_request" && item.secretStatus === "pending") ||
            (item?.type === "link_request" && item.linkStatus === "pending")
          : records.providerThreads.some((thread) =>
              thread.pendingBackgroundTasks?.some(
                (task) => task.taskId === request.id && task.needsUserAction === true,
              ),
            );
    if (!waiting) return;
    const summary = blockerSummary(item);

    let threadId = blocker.threadId;
    let askingRunId = blocker.runId ?? records.nodes[0]?.runId ?? null;
    const seen = new Set<ThreadId>();
    while (!seen.has(threadId)) {
      seen.add(threadId);
      const bound = (yield* withStore((store) => store.bound())).filter(
        (call) => call.threadId === threadId,
      );
      if (bound.length > 0 && askingRunId !== null) {
        const { runs, messages } = yield* threads.getThreadRecords(threadId, ["runs", "messages"], {
          messageRoles: ["user"],
          messageRunIds: [askingRunId],
        });
        const asking = runs.find((run) => run.id === askingRunId);
        const wake =
          messages.length > 0 &&
          messages.every(
            (message) =>
              message.notification !== undefined || message.delegatedCompletion !== undefined,
          );
        for (const runId of new Set(bound.map((call) => call.runId))) {
          const run = runs.find((candidate) => candidate.id === runId);
          // An ended run that is still bound waits on its own wakes, not on the user's next message.
          const continues =
            wake &&
            run?.completedAt != null &&
            asking !== undefined &&
            asking.ordinal > run.ordinal;
          if (runId === askingRunId || continues)
            yield* signal(threadId, runId, "blocked", summary);
        }
      }
      const { thread } = yield* threads.getThreadRecords(threadId, []);
      const parentThreadId = thread.lineage.parentThreadId;
      if (
        blocker.agentAnswers ||
        parentThreadId === null ||
        thread.lineage.relationshipToParent !== "subagent" ||
        isProviderNativeSubagentThread(thread)
      )
        return;
      const { subagents } = yield* threads.getThreadRecords(parentThreadId, ["subagents"], {
        subagentChildThreadIds: [threadId],
      });
      askingRunId = subagents.at(-1)?.runId ?? null;
      threadId = parentThreadId;
    }
  });

  const guarded = <E>(effect: Effect.Effect<void, E>, threadId: string) =>
    effect.pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("voice callback check failed", { threadId, cause }).pipe(
          // Holds the key, so later events do not repeat a failing read each time.
          Effect.andThen(Effect.sleep("1 minute")),
        ),
      ),
    );

  const questionOpen = Effect.fn("VoiceCallbackReactor.questionOpen")(function* (
    threadId: ThreadId,
    requestId: RuntimeRequestId,
  ) {
    const { thread, runtimeRequests, turnItems } = yield* threads.getThreadRecords(
      threadId,
      ["runtimeRequests", "turnItems"],
      {
        runtimeRequestStatuses: ["pending"],
        turnItemTypes: ["user_input_request"],
        turnItemRequestIds: [requestId],
      },
    );
    return (
      !thread.deletedAt &&
      !thread.archivedAt &&
      !thread.settledAt &&
      thread.runtimeMode === "full-access" &&
      thread.interactionMode !== "plan" &&
      thread.lineage.relationshipToParent !== "subagent" &&
      !isProviderNativeSubagentThread(thread) &&
      runtimeRequests.some(
        (r) =>
          r.id === requestId &&
          r.kind === "user_input" &&
          r.status === "pending" &&
          r.responseCapability.type === "message",
      ) &&
      turnItems.some(
        (item) =>
          item.type === "user_input_request" &&
          item.requestId === requestId &&
          item.responseMode === "message" &&
          item.questions.length > 0 &&
          !asksForSecret(item.questions),
      )
    );
  });

  const watchQuestion = (threadId: ThreadId, requestId: RuntimeRequestId, remaining?: number) =>
    FiberMap.run(
      checks,
      `question\n${threadId}\n${requestId}`,
      guarded(
        Effect.gen(function* () {
          let delay = remaining;
          if (delay === undefined) {
            if (!(yield* questionOpen(threadId, requestId))) return;
            delay = yield* withStore((store) => store.watchQuestion(threadId, requestId));
            if (delay === undefined) return;
          }
          yield* Effect.sleep(delay);
          const open = yield* questionOpen(threadId, requestId);
          yield* withStore((store) => store.settleQuestion(threadId, requestId, open));
        }),
        threadId,
      ),
      { onlyIfMissing: true },
    );

  const handle = Effect.fnUntraced(
    function* (event: OrchestrationV2DomainEvent | null) {
      if (!event) {
        for (const timer of yield* withStore((store) => store.questionTimers())) {
          yield* watchQuestion(
            ThreadId.make(timer.threadId),
            RuntimeRequestId.make(timer.requestId),
            timer.delay,
          );
        }
      } else if (
        event.type === "turn-item.updated" &&
        event.payload.type === "user_input_request" &&
        event.payload.responseMode === "message"
      ) {
        // Providers may publish the card and the runtime request in either order.
        yield* watchQuestion(event.threadId, event.payload.requestId);
      } else if (event.type === "runtime-request.updated" && event.payload.kind === "user_input") {
        const request = event.payload;
        if (request.status === "pending" && request.responseCapability.type === "message") {
          yield* watchQuestion(event.threadId, request.id);
        } else {
          yield* withStore((store) => store.settleQuestion(event.threadId, request.id, false));
        }
      }
      const bound = yield* withStore((store) => store.bound());
      for (const call of bound) {
        const threadId = ThreadId.make(call.threadId);
        yield* FiberMap.run(
          waits,
          `${call.threadId}\n${call.runId}`,
          guarded(reportEnd(threadId, RunId.make(call.runId)), threadId),
          { onlyIfMissing: true },
        );
      }
      if (event === null || bound.length === 0) return;
      for (const blocker of blockersOf(event)) {
        yield* FiberMap.run(
          checks,
          `${blocker.threadId}\n${blocker.request.type}\n${blocker.request.id}`,
          guarded(reportBlocker(blocker), blocker.threadId),
          { onlyIfMissing: true },
        );
      }
    },
    Effect.catchCause((cause) => Effect.logWarning("reading voice callbacks failed", { cause })),
  );

  yield* forkParked(
    // The first pass picks up runs that ended while the server was down.
    handle(null).pipe(
      Effect.andThen(
        Stream.runForEach(threads.streamReactorEvents("withTurnItems"), (event) =>
          event.type === "run.created" ||
          event.type === "run.updated" ||
          event.type === "subagent.updated" ||
          (event.type === "runtime-request.updated" && event.payload.kind === "user_input") ||
          (event.type === "turn-item.updated" &&
            event.payload.type === "user_input_request" &&
            event.payload.responseMode === "message") ||
          blockersOf(event).length > 0
            ? handle(event)
            : Effect.void,
        ),
      ),
      Effect.catchCause((cause) =>
        Effect.logWarning("voice callback event stream failed", { cause }),
      ),
    ),
  );
});

export const layer = Layer.effectDiscard(make);
