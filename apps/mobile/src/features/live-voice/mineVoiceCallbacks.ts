import { RemoteEnvironmentAuthorization } from "@t3tools/client-runtime/authorization";
import type { PreparedConnection } from "@t3tools/client-runtime/connection";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { ManagedRelay } from "@t3tools/client-runtime/relay";
import { executeAuthenticatedEnvironmentHttpRequest } from "@t3tools/client-runtime/state/environmentHttpAuth";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import { msg, mSource } from "gt-react-native";
import { AppState } from "react-native";

import { loadOrCreateAgentAwarenessDeviceId } from "../../persistence/imperative";
import { appAtomRegistry } from "../../state/atom-registry";
import { environmentSession, sessionHasScope } from "../../state/session";
import { setThreadComposerError } from "../../state/thread-composer-error";
import { runSpeech } from "../voice-input/voiceDestination";
import { installCallbackReceiver } from "./liveVoice";
import type { CallbackRequest } from "./serverCallback";

function send(prepared: PreparedConnection, deviceId: string, request: CallbackRequest) {
  return runSpeech(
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
  const receiver = installCallbackReceiver(environmentId, {
    ready: () => appAtomRegistry.get(connection) !== null,
    async post(request) {
      deviceId ??= await loadOrCreateAgentAwarenessDeviceId();
      const prepared = appAtomRegistry.get(connection);
      if (!prepared) throw new Error("Disconnected");
      return send(prepared, deviceId, request);
    },
    navigate: (threadId) =>
      navigate(`/threads/${encodeURIComponent(environmentId)}/${encodeURIComponent(threadId)}`),
    focusBlocked: (threadId) =>
      setThreadComposerError(
        scopedThreadKey({ environmentId, threadId: ThreadId.make(threadId) }),
        mSource(msg("Focus blocked the callback. Turn off Focus and request another call.")),
      ),
  });
  if (!receiver) return () => {};
  const wake = () => void receiver.poll();
  const unsubscribe = appAtomRegistry.subscribe(connection, wake, { immediate: true });
  const appState = AppState.addEventListener("change", wake);
  return () => {
    appState.remove();
    unsubscribe();
    receiver.dispose();
  };
}
