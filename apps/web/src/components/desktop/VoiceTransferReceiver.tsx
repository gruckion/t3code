import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { getEnvironmentSpeechStreamUrl } from "@t3tools/client-runtime/voice-input";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { useRouter } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";

import { APP_STAGE_LABEL } from "../../branding";
import { isElectron } from "../../env";
import { useStableCallback } from "../../hooks/useStableCallback";
import { resolveThreadOpenRoute } from "../../lib/sideChatPane";
import { isMacPlatform } from "../../lib/utils";
import {
  liveVoiceThreadKey,
  notifyLiveVoiceCallback,
  type LiveVoiceCallback,
  startRegisteredLiveVoice,
  waitForLiveVoiceStarter,
} from "../../speech/liveVoice";
import { runEnvironmentSpeech } from "../../speech/runEnvironmentSpeech";
import { hasActiveVoiceInputMatching } from "../../speech/voiceInputSession";
import type { VoiceCallback, VoiceCallbackPrompt } from "../../speech/voiceCallback";
import {
  ringForCallback,
  ringForTransfer,
  startVoiceTransferReceiver,
} from "../../speech/voiceTransfer";
import { readThreadShell } from "../../state/entities";
import { primaryEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { readPreparedConnection } from "../../state/session";
import { revealThreadPopout } from "../../threadPopoutStore";
import { toastManager } from "../ui/toast";
import { VoiceCallbackDialog } from "./VoiceCallbackDialog";

const OPEN_THREAD_TIMEOUT_MS = 5_000;

const microphoneBusy = () =>
  liveVoiceThreadKey() !== null || hasActiveVoiceInputMatching(() => true);

/** Without a grant the call would wait for an answer to a prompt. */
async function microphoneReady() {
  if (microphoneBusy()) return false;
  const { state } = await navigator.permissions.query({ name: "microphone" });
  return state === "granted" && !microphoneBusy();
}

/** Takes Live Voice calls that the user moves to this Mac from another device or asked to get. */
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
    if (!(await microphoneReady()) || signal.aborted) return false;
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
  const start = useStableCallback((threadId: ThreadId, callback?: LiveVoiceCallback) => {
    const threadRef = scopeThreadRef(environmentId, threadId);
    if (microphoneBusy() || !startRegisteredLiveVoice(scopedThreadKey(threadRef), callback))
      return false;
    if (!revealThreadPopout(threadRef))
      void window.desktopBridge?.revealWindow().catch(() => undefined);
    return true;
  });
  const [prompt, setPrompt] = useState<VoiceCallbackPrompt | null>(null);
  const show = useStableCallback((next: VoiceCallbackPrompt | null) => {
    setPrompt(next);
    if (next) void window.desktopBridge?.revealWindow().catch(() => undefined);
  });
  const speak = useStableCallback((callback: VoiceCallback) =>
    notifyLiveVoiceCallback(
      scopedThreadKey(scopeThreadRef(environmentId, callback.threadId)),
      callback,
    ),
  );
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
        start: (threadId) => start(threadId),
        onStartFailed,
        callback: {
          speak,
          available: microphoneReady,
          show,
          ring: ringForCallback,
          start: ({ threadId, reason, summary }, events) =>
            start(threadId, { reason, summary, ...events }),
        },
      }),
    [environmentId, onStartFailed, prepare, show, speak, start],
  );
  return <VoiceCallbackDialog prompt={prompt} />;
}
