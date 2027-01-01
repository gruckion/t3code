import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  type ModUiAction,
  type ModUiActionAnswer,
  type ModUiAskAnswer,
  type ModUiClientModule,
  type ModUiPaneRoster,
  type ModUiPush,
  type ModUiRenderAnswer,
  type ModUiRenderRequest,
  ModUiRequestError,
} from "@t3tools/contracts/modUi";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Stream from "effect/Stream";

import { CLAUDE_PROVIDER } from "../orchestration-v2/Adapters/ClaudeAdapterSupport.ts";
import * as ProviderSessionManager from "../orchestration-v2/ProviderSessionManager.ts";
import { RuntimePolicyV2 } from "../orchestration-v2/RuntimePolicy.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import {
  decodeClientModule,
  decodeRenderAnswer,
  decodeWirePaneRoster,
  wireAction,
} from "./modUiWire.ts";

/** Routes a thread's mod UI requests to its live Claude session; a page that opens the thread starts it. */
export class ModUiRequests extends Context.Service<
  ModUiRequests,
  {
    readonly subscribe: (threadId: ThreadId) => Stream.Stream<ModUiPush>;
    readonly render: (input: {
      readonly threadId: ThreadId;
      readonly request: ModUiRenderRequest;
    }) => Effect.Effect<ModUiRenderAnswer, ModUiRequestError>;
    readonly act: (input: {
      readonly threadId: ThreadId;
      readonly action: ModUiAction;
    }) => Effect.Effect<ModUiActionAnswer, ModUiRequestError>;
    readonly clientModule: (input: {
      readonly threadId: ThreadId;
      readonly plugin: string;
    }) => Effect.Effect<ModUiClientModule, ModUiRequestError>;
    readonly panes: (threadId: ThreadId) => Effect.Effect<ModUiPaneRoster, ModUiRequestError>;
    readonly answer: (input: {
      readonly threadId: ThreadId;
      readonly askId: string;
      readonly answer: ModUiAskAnswer;
    }) => Effect.Effect<void, ModUiRequestError>;
  }
>()("t3/modUi/ModUiRequests") {}

const make = Effect.gen(function* () {
  const threadManagement = yield* ThreadManagementService.ThreadManagementService;
  const providerSessions = yield* ProviderSessionManager.ProviderSessionManagerV2;
  const runtimePolicy = yield* RuntimePolicyV2;

  const fail = (threadId: ThreadId, reason: ModUiRequestError["reason"], detail?: string) =>
    new ModUiRequestError({ threadId, reason, ...(detail === undefined ? {} : { detail }) });

  const resolve = Effect.fn("ModUiRequests.resolve")(function* (threadId: ThreadId) {
    const projection = yield* threadManagement
      .getThreadRecords(threadId, ["providerThreads"])
      .pipe(Effect.mapError(() => fail(threadId, "request-failed")));
    // The thread's live provider thread is the last one bound to a session.
    const providerThread = projection.providerThreads.findLast(
      (candidate) => candidate.providerSessionId !== null,
    );
    if (providerThread?.providerSessionId == null) {
      return yield* fail(threadId, "session-stopped");
    }
    const runtime = Option.getOrUndefined(
      yield* providerSessions
        .get(providerThread.providerSessionId)
        .pipe(Effect.mapError(() => fail(threadId, "request-failed"))),
    );
    if (runtime === undefined) return yield* fail(threadId, "session-stopped");
    const modUi: ProviderAdapter.ProviderAdapterModUi | undefined = runtime.modUi;
    if (modUi === undefined) return yield* fail(threadId, "not-serving");
    return { providerThread, modUi };
  });

  const send = Effect.fn("ModUiRequests.send")(function* (
    threadId: ThreadId,
    request: { readonly subtype: `ui_${string}`; readonly [field: string]: unknown },
  ) {
    const { providerThread, modUi } = yield* resolve(threadId);
    return yield* modUi
      .request({ providerThread, request })
      .pipe(
        Effect.mapError((cause) =>
          fail(
            threadId,
            cause._tag === "ProviderAdapterSessionStoppedError"
              ? "session-stopped"
              : "request-failed",
            cause.message,
          ),
        ),
      );
  });

  // Desktop runs the CLI of every open session, so a page that opens a Claude thread whose CLI
  // stopped (a server restart, an idle release) starts it again to draw the thread's mods.
  const wake = Effect.fn("ModUiRequests.wake")(function* (threadId: ThreadId) {
    const {
      thread,
      providerThreads,
      providerSessions: sessions,
      providerTurns,
    } = yield* threadManagement.getThreadRecords(threadId, [
      "providerThreads",
      "providerSessions",
      "providerTurns",
    ]);
    const providerThread = providerThreads.findLast(
      (candidate) => candidate.providerSessionId !== null,
    );
    if (
      thread.deletedAt !== null ||
      providerThread?.providerSessionId == null ||
      providerThread.driver !== CLAUDE_PROVIDER ||
      providerThread.status === "error" ||
      providerThread.nativeThreadRef?.nativeId == null
    )
      return;
    const turns = providerTurns.filter((turn) => turn.providerThreadId === providerThread.id);
    // Claude writes a conversation only once a turn ran, and a turn in flight starts the CLI.
    if (
      !turns.some((turn) => turn.status === "completed" || turn.status === "interrupted") ||
      turns.some((turn) => turn.status === "pending" || turn.status === "running")
    )
      return;
    const modelSelection = thread.modelSelection;
    const resolvedRuntimePolicy = yield* runtimePolicy.resolve({ thread, modelSelection });
    const existingSession = sessions.find(
      (session) => session.id === providerThread.providerSessionId,
    );
    const runtime = yield* providerSessions.open({
      threadId,
      providerSessionId: providerThread.providerSessionId,
      modelSelection,
      runtimePolicy: resolvedRuntimePolicy,
      expectedDriver: providerThread.nativeThreadRef.driver,
      ...(existingSession === undefined ? {} : { resumeFromSession: existingSession }),
      initialNativeThreadId: providerThread.nativeThreadRef.nativeId,
      ...(providerThread.nativeMetadata?.itemIdentityVersion === undefined
        ? {}
        : {
            initialProviderItemIdentityVersion: providerThread.nativeMetadata.itemIdentityVersion,
          }),
    });
    if (runtime.modUi === undefined) return;
    yield* runtime.modUi.wake({
      appThread: thread,
      providerThread,
      modelSelection,
      runtimePolicy: resolvedRuntimePolicy,
    });
  });

  const decoded = <A>(threadId: ThreadId, answer: Option.Option<A>) =>
    Effect.fromOption(answer).pipe(Effect.mapError(() => fail(threadId, "bad-answer")));

  return ModUiRequests.of({
    subscribe: (threadId) =>
      Stream.unwrap(
        wake(threadId).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("mod-ui.wake-failed", { threadId, cause: Cause.pretty(cause) }),
          ),
          // Detached: leaving the page must not stop a CLI half way through its start.
          Effect.forkDetach,
          Effect.as(providerSessions.subscribeModUi(threadId)),
        ),
      ),
    render: Effect.fn("ModUiRequests.render")(function* ({ threadId, request }) {
      const answer = yield* send(threadId, {
        subtype: "ui_render",
        component: request.component,
        instance_id: request.instanceId,
        props: request.props,
        ...(request.viewport === undefined
          ? {}
          : {
              viewport: {
                columns: request.viewport.columns,
                rows: request.viewport.rows,
                ...(request.viewport.isFullscreen === undefined
                  ? {}
                  : { isFullscreen: request.viewport.isFullscreen }),
              },
            }),
      });
      return yield* decoded(threadId, decodeRenderAnswer(answer));
    }),
    act: Effect.fn("ModUiRequests.act")(function* ({ threadId, action }) {
      const answer = yield* send(threadId, wireAction(action));
      const reply: ModUiActionAnswer = Predicate.isObject(answer) ? { ...answer } : {};
      return reply;
    }),
    clientModule: Effect.fn("ModUiRequests.clientModule")(function* ({ threadId, plugin }) {
      const answer = yield* send(threadId, { subtype: "ui_client_module", plugin });
      return yield* decoded(threadId, decodeClientModule(answer));
    }),
    panes: Effect.fn("ModUiRequests.panes")(function* (threadId) {
      const answer = yield* send(threadId, { subtype: "ui_panes" });
      return yield* decoded(threadId, decodeWirePaneRoster(answer));
    }),
    answer: Effect.fn("ModUiRequests.answer")(function* ({ threadId, askId, answer }) {
      const { modUi } = yield* resolve(threadId);
      yield* modUi.answer({ askId, answer });
    }),
  });
});

export const layer = Layer.effect(ModUiRequests, make);
