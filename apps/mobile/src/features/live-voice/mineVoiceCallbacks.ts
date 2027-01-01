import { RemoteEnvironmentAuthorization } from "@t3tools/client-runtime/authorization";
import type { PreparedConnection } from "@t3tools/client-runtime/connection";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { DpopProof, ManagedRelay } from "@t3tools/client-runtime/relay";
import { executeAuthenticatedEnvironmentHttpRequest } from "@t3tools/client-runtime/state/environmentHttpAuth";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/shell";
import { DEFAULT_READ_ALOUD_SETTINGS } from "@t3tools/contracts/readAloud";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as HttpClient from "effect/http/HttpClient";
import { layerRemoteHttpClient } from "@t3tools/client-runtime/rpc";
import * as Dpop from "../cloud/dpop";
import { liveFetch } from "../../lib/liveFetch";
import { readCallbackConnection } from "../../connection/catalog-store";
import * as MobileSecureStorage from "../../persistence/mobile-secure-storage";
import * as MobileStorage from "../../persistence/mobile-storage";
import { getEnvironmentSpeechStreamUrl } from "@t3tools/client-runtime/voice-input";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import { msg, mSource } from "gt-react-native";
import { AppState } from "react-native";

import { loadOrCreateAgentAwarenessDeviceId } from "../../persistence/imperative";
import { appAtomRegistry } from "../../state/atom-registry";
import { environmentSession, sessionHasScope } from "../../state/session";
import { setThreadComposerError } from "../../state/thread-composer-error";
import { runSpeech } from "../voice-input/voiceDestination";
import { mobilePreferencesAtom } from "../../state/preferences";
import { environmentThreadDetails, environmentThreadShells } from "../../state/threads";
import { installCallbackReceiver, startLiveVoice } from "./liveVoice";
import { liveVoiceThread } from "./LiveVoiceThreadSync";
import { liveMessageSender } from "./sendLiveMessage";
import type { CallbackAnswer, CallbackRequest } from "./serverCallback";
import { receiveSiriCalls } from "./siriCall";
import { callAudio } from "./voiceAudioRoute";

// A PushKit launch may never activate the UI. Build just the signed HTTP client, without
// opening the protected database, mounting the workspace, or creating a new device identity.
const pushHttp = Layer.merge(
  layerRemoteHttpClient(liveFetch),
  DpopProof.layerSigner({
    keyStore: "expo-secure-store",
    loadOrCreateKey: Dpop.loadCallbackProofKey(),
  }).pipe(Layer.provide(Dpop.layer)),
);
function runPush<A, E>(
  effect: Effect.Effect<A, E, HttpClient.HttpClient | ManagedRelay.ManagedRelayDpopSigner>,
) {
  return Effect.runPromise(effect.pipe(Effect.provide(pushHttp)));
}

type Request = CallbackRequest | { action: "request"; threadId: string };

function send(
  prepared: PreparedConnection,
  deviceId: string,
  request: Request,
  run: typeof runSpeech,
) {
  return run(
    Effect.gen(function* () {
      return yield* executeAuthenticatedEnvironmentHttpRequest({
        group: "voice",
        prepared,
        signer: yield* Effect.serviceOption(ManagedRelay.ManagedRelayDpopSigner),
        remoteAuthorization: yield* Effect.serviceOption(
          RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization,
        ),
        method: "POST",
        url: (urls) => urls.callbacks(),
        timeoutMs: 5000,
        requestInit: { redirect: "error" },
        request: ({ client, headers }) =>
          client.callbacks({ headers, payload: { deviceId, ...request } }),
      });
    }),
  );
}

export function installMineVoiceCallbacks(navigate: (href: string) => void) {
  const configured = process.env.EXPO_PUBLIC_MINE_CALLBACK_ENVIRONMENT_ID;
  if (!configured) return () => {};
  const environmentId = EnvironmentId.make(configured);
  const connection = Atom.make((get) => {
    const route = Option.getOrNull(
      get(environmentSession.preparedConnectionValueAtom(environmentId)),
    );
    if (!route?.httpAuthorization || route.environmentId !== environmentId) return null;
    return sessionHasScope(
      get(environmentSession.sessionStateAtom(environmentId)),
      AuthOrchestrationOperateScope,
    )
      ? route
      : null;
  });
  let deviceId: string | undefined;
  let background: PreparedConnection | null = null;
  const current = () => appAtomRegistry.get(connection) ?? background;
  async function restorePush() {
    if (appAtomRegistry.get(connection)) return;
    const paired = await Effect.runPromise(
      Effect.gen(function* () {
        const prepared = yield* readCallbackConnection();
        if (!prepared || prepared.environmentId !== environmentId) return null;
        const id = yield* (yield* MobileStorage.make()).loadAgentAwarenessDeviceId;
        return id ? { prepared, id } : null;
      }).pipe(Effect.provide(MobileSecureStorage.layer)),
    );
    if (!paired || appAtomRegistry.get(connection) || AppState.currentState === "active") return;
    const prepared = await runPush(
      RemoteEnvironmentAuthorization.prepareCallbackConnection(paired.prepared),
    );
    if (appAtomRegistry.get(connection) || AppState.currentState === "active") return;
    deviceId = paired.id;
    background = prepared;
  }
  // A push can launch the app behind the lock screen without mounting any thread.
  function answer(threadId: string, call?: CallbackAnswer): boolean {
    const prepared = current();
    if (!prepared) return false;
    const thread = { environmentId, threadId: ThreadId.make(threadId) };
    const threadKey = scopedThreadKey(thread);
    const detail = environmentThreadDetails.threadAtom(thread);
    const shell = () => appAtomRegistry.get(environmentThreadShells.threadShellAtom(thread));
    void startLiveVoice({
      environmentId,
      threadKey,
      callback: true,
      ...(call && { serverCall: call }),
      prepared,
      ...(prepared === background && {
        callbackStreamUrl: () => runPush(getEnvironmentSpeechStreamUrl(prepared)),
      }),
      answer: () => answer(threadId),
      subscribeThread: (update) => appAtomRegistry.subscribe(detail, update, { immediate: true }),
      thread: liveVoiceThread(
        appAtomRegistry.get(detail),
        threadRuntimeIsActive(shell()?.runtime ?? null),
      ),
      readAloudSettings: () => {
        const preferences = appAtomRegistry.get(mobilePreferencesAtom);
        return AsyncResult.isSuccess(preferences)
          ? (preferences.value.readAloud ?? DEFAULT_READ_ALOUD_SETTINGS)
          : DEFAULT_READ_ALOUD_SETTINGS;
      },
      send: liveMessageSender(thread, () => shell()?.runtimeMode),
      resolve: mSource,
      onError: (message) => setThreadComposerError(threadKey, message),
    });
    return true;
  }
  async function post(request: Request) {
    deviceId ??= await loadOrCreateAgentAwarenessDeviceId();
    const prepared = current();
    if (!prepared) throw new Error("Disconnected");
    return send(prepared, deviceId, request, prepared === background ? runPush : runSpeech);
  }
  const receiver = installCallbackReceiver(environmentId, {
    answer: (call) => answer(call.context.threadId, call),
    restorePush,
    ready: () => current() !== null,
    post,
    navigate: (threadId) =>
      navigate(`/threads/${encodeURIComponent(environmentId)}/${encodeURIComponent(threadId)}`),
    focusBlocked: (threadId) =>
      setThreadComposerError(
        scopedThreadKey({ environmentId, threadId: ThreadId.make(threadId) }),
        mSource(msg("Focus blocked the callback. Turn off Focus and request another call.")),
      ),
  });
  if (!receiver) return () => {};
  const wake = () => {
    if (appAtomRegistry.get(connection) || AppState.currentState === "active") background = null;
    void receiver.poll();
  };
  const unsubscribe = appAtomRegistry.subscribe(connection, wake, { immediate: true });
  const stopSiriCalls = receiveSiriCalls(callAudio, async (threadId) => {
    await restorePush();
    return (await post({ action: "request", threadId })).ok;
  });
  const appState = AppState.addEventListener("change", wake);
  return () => {
    stopSiriCalls();
    appState.remove();
    unsubscribe();
    receiver.dispose();
  };
}
