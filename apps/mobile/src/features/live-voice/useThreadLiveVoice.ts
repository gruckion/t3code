import type { SendVoiceMessage } from "@t3tools/client-runtime/live-voice";
import { usePreparedConnection } from "../../state/session";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Option from "effect/Option";
import { msg, useMessages } from "gt-react-native";
import { useEffect } from "react";

import { appAtomRegistry } from "../../state/atom-registry";
import { setThreadComposerError } from "../../state/thread-composer-error";
import { environmentThreadDetails } from "../../state/threads";
import { useReadAloudSettings } from "../read-aloud/useReadAloudSettings";
import { liveVoiceThread } from "./LiveVoiceThreadSync";
import {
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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases the microphone when the screen moves to another thread or unmounts
  useEffect(
    () => () => {
      if (threadKey && liveVoiceThreadKey() === threadKey) stopLiveVoice();
    },
    [threadKey],
  );

  const start = (thread: ScopedThreadRef, key: string) => {
    if (!route) {
      setThreadComposerError(key, m(msg("Environment disconnected")));
      return;
    }
    void startLiveVoice({
      threadKey: key,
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

  return {
    available: input.enabled && route !== null && input.thread !== null,
    active,
    toggle: () => {
      if (active) return stopLiveVoice();
      if (input.thread && threadKey) start(input.thread, threadKey);
    },
  };
}
