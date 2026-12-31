import { fetchVoiceTranscript, type SendVoiceMessage } from "@t3tools/client-runtime/live-voice";
import { getEnvironmentSpeechStreamUrl } from "@t3tools/client-runtime/voice-input";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Option from "effect/Option";
import { msg, useMessages } from "gt-react-native";
import { useLayoutEffect, useRef, useState } from "react";

import { appAtomRegistry } from "../../state/atom-registry";
import { useEnvironmentScope, usePreparedConnection } from "../../state/session";
import { setThreadComposerError } from "../../state/thread-composer-error";
import { environmentThreadDetails } from "../../state/threads";
import { useReadAloudSettings } from "../read-aloud/useReadAloudSettings";
import { runSpeech } from "../voice-input/voiceDestination";
import { liveVoiceThread } from "./LiveVoiceThreadSync";
import {
  clearVoiceCallback,
  liveVoiceThreadKey,
  startLiveVoice,
  stopLiveVoice,
  useLiveVoiceSnapshot,
} from "./liveVoice";

export function useThreadLiveVoice(input: {
  readonly thread: ScopedThreadRef | null;
  /** False for threads this connection cannot operate. */
  readonly enabled: boolean;
  readonly running: boolean;
  readonly send: SendVoiceMessage;
}) {
  const m = useMessages();
  const threadKey = input.thread ? scopedThreadKey(input.thread) : null;
  const route = Option.getOrNull(usePreparedConnection(input.thread?.environmentId ?? null));
  const readAloudSettings = useReadAloudSettings();
  const snapshot = useLiveVoiceSnapshot(threadKey);
  const active = snapshot.state !== "off";
  const [transcriptKey, setTranscriptKey] = useState<string | null>(null);

  // A blocking question hides the composer (enabled=false) while the user still has thread access.
  const canOperate = useEnvironmentScope(
    input.thread?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  const canCall = canOperate && route !== null && threadKey !== null;
  const available = input.enabled && canCall;
  const answer = useRef<() => boolean>(() => false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- revoke native actions when this thread or its signed-in connection goes away
  useLayoutEffect(() => {
    if (!threadKey || !canCall) return;
    return () => {
      if (liveVoiceThreadKey() === threadKey) stopLiveVoice();
      clearVoiceCallback(threadKey, true);
    };
  }, [threadKey, canCall]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancel the native restart watch only when leaving its thread, across temporary host disconnects
  useLayoutEffect(
    () => () => {
      if (threadKey) clearVoiceCallback(threadKey);
    },
    [threadKey],
  );

  const start = (thread: ScopedThreadRef, key: string, callback = false) => {
    if (!route) {
      setThreadComposerError(key, m(msg("Environment disconnected")));
      return;
    }
    setTranscriptKey(null);
    void startLiveVoice({
      environmentId: thread.environmentId,
      threadKey: key,
      ...(callback && { callback: true }),
      subscribeThread: (update) =>
        appAtomRegistry.subscribe(environmentThreadDetails.threadAtom(thread), update, {
          immediate: true,
        }),
      answer: () => answer.current(),
      prepared: route,
      readAloudSettings: () => readAloudSettings,
      // Replies already in the thread are not read; only those that arrive during the session.
      thread: liveVoiceThread(
        appAtomRegistry.get(environmentThreadDetails.threadAtom(thread)),
        input.running,
      ),
      send: input.send,
      resolve: m,
      onError: (message) => setThreadComposerError(key, message),
    });
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- CallKit can answer long after hang-up, with a new connection and send handler
  useLayoutEffect(() => {
    answer.current = () => {
      if (!canCall || !input.thread || !threadKey) return false;
      if (!input.enabled) {
        const detail = appAtomRegistry.get(environmentThreadDetails.threadAtom(input.thread));
        if (
          !detail?.projection.runtimeRequests.some(
            (request) =>
              request.kind === "user_input" &&
              request.status === "pending" &&
              request.responseCapability.type !== "message",
          )
        )
          return false;
      }
      start(input.thread, threadKey, true);
      return true;
    };
  });

  return {
    available,
    active,
    snapshot,
    transcriptOpen: available && !active && transcriptKey === threadKey,
    openTranscript: () => {
      if (!available || !route || !input.thread || !threadKey) return;
      setTranscriptKey(threadKey);
      if (liveVoiceThreadKey() !== threadKey) {
        fetchVoiceTranscript(threadKey, (signal) =>
          runSpeech(getEnvironmentSpeechStreamUrl(route), signal),
        );
      }
    },
    closeTranscript: () => setTranscriptKey(null),
    toggle: () => {
      if (active) return stopLiveVoice();
      if (available && input.thread && threadKey) start(input.thread, threadKey);
    },
  };
}
