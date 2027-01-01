import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProjectService } from "../project/ProjectService.ts";
import { ServerConfig } from "../config.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import { resolveAgentTools } from "../mcp/resolveAgentTools.ts";
import { McpSessionRegistry } from "../mcp/McpSessionRegistry.ts";
import { ProjectionStoreV2 } from "../orchestration-v2/ProjectionStore.ts";
import { OrchestratorV2 } from "../orchestration-v2/Orchestrator.ts";
import { makeVoiceDeliveryLookup } from "./voiceReceipts.ts";
import { makeVoiceQueueEditor } from "./voiceQueue.ts";
import { makeVoiceSender } from "./voiceSender.ts";
import { makeVoiceAnswerer } from "./voiceAnswer.ts";
import { voiceDelegateModel, voiceInstructions } from "./voiceInstructions.ts";
import { makeVoiceThread } from "./voiceThread.ts";
import { isDirectLoopbackRequest } from "../auth/utils.ts";
import { makeMacTransfers } from "./macTransfer.ts";
import { callbackStore } from "./callbackStore.ts";
import { voiceHistory, type VoiceActivity, type VoiceTurn } from "./voiceHistory.ts";
import {
  AuthFilesystemReadScope,
  AuthStandardClientScopes,
  AuthOrchestrationOperateScope,
} from "@t3tools/contracts/auth";
import {
  SPEECH_STREAM_PATH,
  SPEECH_STREAM_MAX_CHUNK_BYTES,
  SpeechStreamCommand,
  SPEECH_MAX_OPTIONS_BYTES,
  type SpeechStreamEvent,
} from "@t3tools/contracts/speech";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Socket from "effect/socket/Socket";
import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import { restoreWork, runRealtimeSocket } from "./realtime.ts";
import * as SpeechService from "./SpeechService.ts";

// A recording client streams audio continuously; behind a proxy a vanished
// client never closes the server side, so silence is the only sign it is gone.
const SPEECH_SOCKET_IDLE_TIMEOUT = "15 seconds";
// A frame left unanswered this many idle periods (two minutes) means the engine is stuck;
// the client gives up after the same time.
const SPEECH_SOCKET_STALLED_PERIODS = 8;

const encodeSnapshot = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const decodeCommand = Schema.decodeUnknownEffect(Schema.fromJsonString(SpeechStreamCommand));

/** One socket owns one stream. Audio is processed and acknowledged in arrival order. */
export const runSpeechSocket = Effect.fn("speech.runSocket")(function* (
  socket: Socket.Socket,
  speech: Pick<SpeechService.SpeechService["Service"], "startStream">,
) {
  const scope = yield* Scope.Scope;
  const writer = yield* socket.writer;
  const send = (event: SpeechStreamEvent) => writer.write(JSON.stringify(event));
  let stream: SpeechService.SpeechStream | undefined;
  let ended = false;
  const fail = Effect.fn("speech.failSocket")(function* (message: string) {
    if (ended) return;
    ended = true;
    yield* send({ type: "error", message });
    yield* writer.write(new Socket.CloseEvent(1008, "Speech stream ended"));
  });
  const receive = (data: string | Uint8Array) => {
    if (ended) return Effect.void;
    return Effect.gen(function* () {
      if (typeof data === "string") {
        if (Buffer.byteLength(data, "utf8") > SPEECH_MAX_OPTIONS_BYTES)
          return yield* fail("Invalid speech stream command.");
        const command = yield* decodeCommand(data);
        if (command.type === "start") {
          if (stream) return yield* fail("Speech stream already started.");
          stream = yield* speech
            .startStream(command.options, {
              audioEncoding: command.audioEncoding,
              partialText: command.partialText,
              voiceActivity: command.voiceActivity === true,
            })
            .pipe(Scope.provide(scope));
          yield* send({ type: "ready" });
          return;
        }
        if (!stream) return yield* fail("Start speech transcription before finishing.");
        const text = yield* stream.finish;
        ended = true;
        yield* send({ type: "finished", text });
        yield* writer.write(new Socket.CloseEvent(1000));
      } else {
        if (data.byteLength > SPEECH_STREAM_MAX_CHUNK_BYTES)
          return yield* fail("Speech audio chunk is too large.");
        if (!stream) return yield* fail("Start speech transcription before sending audio.");
        const { vad, revision, text } = yield* stream.feed(data);
        if (vad) for (const state of vad) yield* send({ type: "vad", state });
        yield* send({ type: "update", revision, text });
      }
    }).pipe(
      Effect.catch((cause) =>
        Effect.logError("live transcription operation failed", { cause }).pipe(
          Effect.andThen(fail("Live transcription failed. Please try recording again.")),
        ),
      ),
    );
  };
  const reader = yield* socket.reader;
  // Silence only counts while every received frame has been answered.
  let unanswered = 0;
  const activity = yield* Queue.sliding<void>(1);
  const idle = Effect.gen(function* () {
    let silentPeriods = 0;
    while (true) {
      const heard = yield* Queue.take(activity).pipe(
        Effect.timeoutOption(SPEECH_SOCKET_IDLE_TIMEOUT),
      );
      if (Option.isSome(heard)) silentPeriods = 0;
      else if (unanswered === 0 || ++silentPeriods >= SPEECH_SOCKET_STALLED_PERIODS) return;
    }
  });
  const read = Effect.gen(function* () {
    const pending = yield* Queue.bounded<string | Uint8Array>(2);
    yield* Effect.forever(
      Queue.take(pending).pipe(
        Effect.flatMap(receive),
        Effect.andThen(() => {
          unanswered--;
          return Queue.offer(activity, undefined);
        }),
      ),
    ).pipe(Effect.forkScoped);
    while (true) {
      const frames = yield* reader.pull;
      unanswered += frames.length;
      yield* Queue.offer(activity, undefined);
      yield* Effect.forEach(frames, (frame) => Queue.offer(pending, frame), {
        discard: true,
      });
    }
  });
  yield* Effect.raceFirst(read, idle).pipe(Effect.ignore);
});

export const sendVoiceHistory = Effect.fn("speech.sendVoiceHistory")(function* (
  socket: Socket.Socket,
  items: ReadonlyArray<VoiceTurn>,
  activity: ReadonlyArray<VoiceActivity>,
) {
  const writer = yield* socket.writer;
  // Acquiring the reader opens the socket even though history needs no input.
  yield* socket.reader;
  yield* writer.write(
    yield* encodeSnapshot({ type: "history", protocol: 2, items, activity }).pipe(Effect.orDie),
  );
  yield* writer.write(new Socket.CloseEvent(1000));
});

export const speechStreamRouteLayer = Layer.unwrap(
  Effect.gen(function* () {
    const auth = yield* EnvironmentAuth.EnvironmentAuth;
    const speech = yield* SpeechService.SpeechService;
    const { stateDir } = yield* ServerConfig;
    const callbacks = () => callbackStore(stateDir + "/voice-callbacks");
    const macTransfers = makeMacTransfers(callbacks);
    const registry = yield* McpSessionRegistry;
    const settings = yield* ServerSettingsService;
    const projects = yield* ProjectService;
    const projections = yield* ProjectionStoreV2;
    const runPromise = Effect.runPromiseWith(yield* Effect.context<never>());
    const orchestrator = yield* OrchestratorV2;
    const routeScope = yield* Scope.Scope;
    return HttpRouter.add(
      "GET",
      SPEECH_STREAM_PATH,
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const session = yield* auth
          .authenticateWebSocketUpgrade(request, "media")
          .pipe(Effect.result);
        if (session._tag === "Failure") return HttpServerResponse.empty({ status: 401 });
        if (!session.success.scopes.includes(AuthOrchestrationOperateScope))
          return HttpServerResponse.empty({ status: 403 });
        const query = new URL(request.url, "http://localhost").searchParams;
        const realtime = query.get("mode") === "conversation";
        const supportsControls = query.get("voiceControls") === "1";
        const receiver = query.get("mode") === "voice-transfer";
        const local = isDirectLoopbackRequest(request);
        if (receiver && !local) return HttpServerResponse.empty({ status: 403 });
        const historyOnly = query.get("mode") === "voice-history";
        const id = realtime || historyOnly ? query.get("threadId") : null;
        if (historyOnly && !id) return HttpServerResponse.empty({ status: 400 });
        if (
          (id || receiver) &&
          ((id && !/^[a-zA-Z0-9_.:-]{1,160}$/.test(id)) ||
            !AuthStandardClientScopes.every((scope) => session.success.scopes.includes(scope)))
        ) {
          return HttpServerResponse.empty({ status: 403 });
        }
        const socket = yield* request.upgrade;
        yield* Effect.scoped(
          Effect.gen(function* () {
            if (receiver) return yield* macTransfers.listen(socket);
            if (historyOnly && id) {
              const history = voiceHistory(stateDir, id);
              const source = makeVoiceThread(projections, ThreadId.make(id));
              return yield* sendVoiceHistory(
                socket,
                history.restore(),
                yield* restoreWork(history, source),
              );
            }
            if (!realtime) return yield* runSpeechSocket(socket, speech);
            if (!id) return yield* runRealtimeSocket(socket, undefined, supportsControls);
            const threadId = ThreadId.make(id);
            const shell = yield* projections.getThreadShell(threadId).pipe(Effect.orDie);
            const fullAccess =
              shell?.runtimeMode === "full-access" && shell.interactionMode !== "plan";
            const tools =
              shell && fullAccess
                ? resolveAgentTools(
                    yield* settings.getSettings.pipe(Effect.orDie),
                    shell.projectId,
                    shell.toolOverrides,
                  )
                : undefined;
            let detached: { finished: Promise<void>; stop: () => void } | undefined;
            const mcp = shell
              ? (yield* Effect.acquireRelease(
                  registry.issue({
                    threadId,
                    providerInstanceId: shell.providerInstanceId,
                    browserToolsAvailable: fullAccess,
                  }),
                  ({ config }) => {
                    const revoke = registry.revokeProviderSession(config.providerSessionId);
                    if (!detached) return revoke;
                    // Work that outlives the socket keeps its read access until it ends.
                    const { finished, stop } = detached;
                    return Effect.promise(() => finished).pipe(
                      Effect.interruptible,
                      Effect.onInterrupt(() => Effect.sync(stop)),
                      Effect.ensuring(revoke),
                      Effect.forkIn(routeScope, { startImmediately: true }),
                      Effect.asVoid,
                    );
                  },
                )).config
              : undefined;
            const sourceRoot =
              shell && fullAccess && session.success.scopes.includes(AuthFilesystemReadScope)
                ? (shell.worktreePath ??
                  (yield* projects.getById(shell.projectId).pipe(
                    Effect.map((project) => Option.getOrUndefined(project)?.workspaceRoot),
                    Effect.orElseSucceed(() => undefined),
                  )))
                : undefined;
            const history = voiceHistory(stateDir, id);
            const messages = (options: {
              afterPosition?: number;
              beforePosition?: number;
              limit: number;
            }) =>
              projections.getTimelinePage(threadId, { view: "messages", ...options }).pipe(
                Effect.map(({ items }) =>
                  items.flatMap(({ item }) =>
                    item.type === "user_message" || item.type === "assistant_message"
                      ? [{ role: item.type, text: item.text.slice(0, 520) }]
                      : [],
                  ),
                ),
                Effect.orElseSucceed(() => []),
              );
            const snapshot = shell
              ? yield* encodeSnapshot({
                  threadId,
                  projectId: shell.projectId,
                  title: shell.title.slice(0, 180),
                  branch: shell.branch,
                  status: shell.status,
                  goal: shell.goal?.objective.slice(0, 500),
                  activeAgents: shell.runningSubagentCount ?? 0,
                  background: shell.pendingBackgroundTasks
                    ?.slice(0, 4)
                    .map((task) => task.description?.slice(0, 160) ?? task.kind),
                  opening:
                    shell.itemCount > 6
                      ? yield* messages({ afterPosition: -1, limit: 1 })
                      : undefined,
                  recent: yield* messages({ beforePosition: Number.POSITIVE_INFINITY, limit: 6 }),
                }).pipe(Effect.orDie)
              : undefined;
            const source = query.get("transferFrom");
            const onMac = source === "mac" && local;
            if (shell && fullAccess) {
              const release = callbacks().voiceOpened(threadId);
              yield* Effect.addFinalizer(() => Effect.sync(release));
            }
            yield* runRealtimeSocket(
              socket,
              {
                model: voiceDelegateModel,
                timedCallback: query.get("timedCallback") === "1",
                onDetached: (finished, stop) => {
                  detached = { finished, stop };
                },
                ...(shell && supportsControls && query.get("voiceCallbacks") === "1"
                  ? {
                      ...((source === "iphone" || onMac) && {
                        transfer: {
                          source,
                          prepare: async (target) => {
                            const current = await runPromise(projections.getThreadShell(threadId));
                            if (!current || current.deletedAt || current.id !== threadId) return;
                            if (source === "mac" && target === "iphone")
                              return callbacks().preparePhoneTransfer(id);
                            if (
                              source === "iphone" &&
                              target === "mac" &&
                              callbacks().isCurrentPhone(session.success.sessionId)
                            )
                              return macTransfers.prepare(id);
                          },
                        },
                      }),
                      callbacks: {
                        activeRun: async () => {
                          const current = await runPromise(projections.getThreadShell(threadId));
                          if (!current || current.id !== threadId || current.deletedAt)
                            throw new Error("Voice thread unavailable.");
                          return current.activeRunId ?? undefined;
                        },
                        command: (input, runId) =>
                          callbacks().command(threadId, input, runId, onMac ? "mac" : undefined),
                        undelivered: {
                          read: () => callbacks().undelivered(threadId),
                          offered: (ids) => callbacks().markOffered(threadId, ids),
                        },
                      },
                    }
                  : {}),
                instructions: voiceInstructions(snapshot, fullAccess),
                history,
                initialItems: history.read(),
                pendingFindings: history.pendingFindings(),
                ...(shell ? { voiceThread: makeVoiceThread(projections, threadId) } : {}),
                ...(fullAccess
                  ? {
                      editQueue: makeVoiceQueueEditor(orchestrator, threadId),
                      lookupDelivery: makeVoiceDeliveryLookup(projections, threadId),
                      sendMessage: makeVoiceSender(
                        orchestrator,
                        projections,
                        threadId,
                        source === "iphone" ? "mobile" : "web",
                        auth.listSessions().pipe(
                          Effect.map((sessions) =>
                            sessions.some(
                              ({ sessionId, scopes }) =>
                                sessionId === session.success.sessionId &&
                                AuthStandardClientScopes.every((scope) => scopes.includes(scope)),
                            ),
                          ),
                          Effect.orElseSucceed(() => false),
                        ),
                      ),
                      answerQuestion: makeVoiceAnswerer(
                        orchestrator,
                        projections,
                        threadId,
                        source === "iphone" ? "mobile" : "web",
                      ),
                    }
                  : {}),
                ...(sourceRoot ? { sourceRoot } : {}),
                ...(mcp ? { mcp } : {}),
                ...(tools ? { tools } : {}),
              },
              supportsControls,
            );
          }),
        );
        return HttpServerResponse.empty();
      }),
    );
  }),
);
