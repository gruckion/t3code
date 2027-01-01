import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { getEnvironmentSpeechStreamUrl } from "@t3tools/client-runtime/voice-input";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { useRouter } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useEffect } from "react";

import { APP_STAGE_LABEL } from "../../branding";
import { isElectron } from "../../env";
import { useStableCallback } from "../../hooks/useStableCallback";
import { resolveThreadOpenRoute } from "../../lib/sideChatPane";
import { isMacPlatform } from "../../lib/utils";
import {
  liveVoiceThreadKey,
  startRegisteredLiveVoice,
  waitForLiveVoiceStarter,
} from "../../speech/liveVoice";
import { runEnvironmentSpeech } from "../../speech/runEnvironmentSpeech";
import { hasActiveVoiceInputMatching } from "../../speech/voiceInputSession";
import { ringForTransfer, startVoiceTransferReceiver } from "../../speech/voiceTransfer";
import { readThreadShell } from "../../state/entities";
import { primaryEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { readPreparedConnection } from "../../state/session";
import { revealThreadPopout } from "../../threadPopoutStore";
import { toastManager } from "../ui/toast";

const OPEN_THREAD_TIMEOUT_MS = 5_000;

const microphoneBusy = () =>
  liveVoiceThreadKey() !== null || hasActiveVoiceInputMatching(() => true);

/** Takes Live Voice calls that the user moves to this Mac from another device. */
export function VoiceTransferReceiver() {
  const environmentId = useAtomValue(primaryEnvironmentIdAtom);
  // T3 Code (Mine) is built on the nightly channel.
  if (!isElectron || !isMacPlatform(navigator.platform) || APP_STAGE_LABEL !== "Nightly")
    return null;
  return environmentId === null ? null : <Receiver environmentId={environmentId} />;
}

function Receiver({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const router = useRouter();
  const gt = useGT();
  const prepare = useStableCallback(async (threadId: ThreadId, signal: AbortSignal) => {
    if (microphoneBusy()) return false;
    // Without a grant the call would wait for an answer to a prompt.
    const { state } = await navigator.permissions.query({ name: "microphone" });
    if (state !== "granted" || signal.aborted || microphoneBusy()) return false;
    const threadRef = scopeThreadRef(environmentId, threadId);
    if (!revealThreadPopout(threadRef)) {
      await router.navigate({
        to: "/$environmentId/$threadId",
        params: resolveThreadOpenRoute(threadRef, readThreadShell(threadRef), false),
      });
    }
    const ready = await waitForLiveVoiceStarter(
      scopedThreadKey(threadRef),
      AbortSignal.any([signal, AbortSignal.timeout(OPEN_THREAD_TIMEOUT_MS)]),
    );
    return ready && !microphoneBusy();
  });
  const start = useStableCallback((threadId: ThreadId) => {
    const threadRef = scopeThreadRef(environmentId, threadId);
    if (microphoneBusy() || !startRegisteredLiveVoice(scopedThreadKey(threadRef))) return false;
    if (!revealThreadPopout(threadRef))
      void window.desktopBridge?.revealWindow().catch(() => undefined);
    return true;
  });
  const onStartFailed = useStableCallback(() => {
    toastManager.add({ type: "error", title: gt`Live voice stopped` });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds the socket on which this computer's server offers calls
  useEffect(
    () =>
      startVoiceTransferReceiver({
        url: async () => {
          const prepared = readPreparedConnection(environmentId);
          if (!prepared) throw new Error("Environment not connected");
          return runEnvironmentSpeech(getEnvironmentSpeechStreamUrl(prepared));
        },
        prepare,
        ring: ringForTransfer,
        start,
        onStartFailed,
      }),
    [environmentId, onStartFailed, prepare, start],
  );
  return null;
}
