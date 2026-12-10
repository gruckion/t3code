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
  type ThreadId,
} from "@t3tools/contracts";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Stream from "effect/Stream";

import * as ProviderSessionManager from "../orchestration-v2/ProviderSessionManager.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import {
  decodeClientModule,
  decodeRenderAnswer,
  decodeWirePaneRoster,
  wireAction,
} from "./modUiWire.ts";

/** Routes a thread's mod UI requests to its live Claude session; never starts one. */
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
    const modUi: ProviderAdapter.ProviderAdapterV2ModUi | undefined = runtime.modUi;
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

  const decoded = <A>(threadId: ThreadId, answer: Option.Option<A>) =>
    Effect.fromOption(answer).pipe(Effect.mapError(() => fail(threadId, "bad-answer")));

  return ModUiRequests.of({
    subscribe: (threadId) => providerSessions.subscribeModUi(threadId),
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
