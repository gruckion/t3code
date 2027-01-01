import { useFocusEffect } from "@react-navigation/native";
import { fetchVoiceTranscript, type SendVoiceMessage } from "@t3tools/client-runtime/live-voice";
import { getEnvironmentSpeechStreamUrl } from "@t3tools/client-runtime/voice-input";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Option from "effect/Option";
import { msg, useMessages } from "gt-react-native";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { appAtomRegistry } from "../../state/atom-registry";
import {
  environmentSession,
  readEnvironmentScope,
  useEnvironmentScope,
  usePreparedConnection,
} from "../../state/session";
import { setThreadComposerError } from "../../state/thread-composer-error";
import { environmentThreadDetails } from "../../state/threads";
import { useReadAloudSettings } from "../read-aloud/useReadAloudSettings";
import { runSpeech } from "../voice-input/voiceDestination";
import type { CallbackAnswer } from "./serverCallback";
import { liveVoiceThread } from "./LiveVoiceThreadSync";
import { rememberSiriCallThread } from "./siriCall";
import {
  bindServerCallback,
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
  readonly canReceiveCallback: boolean;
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
  const answer = useRef<(key: string, call?: CallbackAnswer) => boolean | undefined>(
    () => undefined,
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- stop capture and passive watches when the composer loses access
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

  const start = (
    thread: ScopedThreadRef,
    key: string,
    callback: boolean | CallbackAnswer = false,
  ) => {
    // An explicit callback may outlive this composer. Recheck the original host before opening the mic.
    if (callback && !readEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope)) {
      setThreadComposerError(key, m(msg("Live voice is not available here.")));
      return false;
    }
    const prepared = callback
      ? Option.getOrNull(
          appAtomRegistry.get(environmentSession.preparedConnectionValueAtom(thread.environmentId)),
        )
      : route;
    if (!prepared) {
      setThreadComposerError(key, m(msg("Environment disconnected")));
      return false;
    }
    if (!callback) setTranscriptKey(null);
    rememberSiriCallThread(thread);
    void startLiveVoice({
      environmentId: thread.environmentId,
      threadKey: key,
      ...(callback && { callback: true }),
      ...(typeof callback === "object" && { serverCall: callback }),
      subscribeThread: (update) =>
        appAtomRegistry.subscribe(environmentThreadDetails.threadAtom(thread), update, {
          immediate: true,
        }),
      // If the same component now shows a different thread, retain this call's recipient.
      answer: () => answer.current(key) ?? start(thread, key, true),
      prepared,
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
    return true;
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- CallKit can answer long after hang-up, with a new connection and send handler
  useLayoutEffect(() => {
    answer.current = (key, call) => {
      if (key !== threadKey) return undefined;
      if (!canCall || !input.thread || !threadKey) return false;
      if (!input.enabled && !call) {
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
      setTranscriptKey(null);
      return start(input.thread, threadKey, call ?? true);
    };
  });

  useFocusEffect(
    useCallback(() => {
      if (!threadKey || !canCall || !input.canReceiveCallback) return;
      return bindServerCallback(threadKey, (call) => answer.current(threadKey, call) === true);
    }, [threadKey, canCall, input.canReceiveCallback]),
  );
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
