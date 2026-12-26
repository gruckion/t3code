import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";
import { msg, useMessages } from "gt-react-native";
import { useEffect } from "react";

import { appAtomRegistry } from "../../state/atom-registry";
import { setThreadComposerError } from "../../state/thread-composer-error";
import { environmentThreadDetails } from "../../state/threads";
import { useReadAloudSettings } from "../read-aloud/useReadAloudSettings";
import { voiceConnectionAtom, voiceGrantAtom } from "../voice-input/voiceDestination";
import { isLiveAudioAvailable } from "./liveAudioSource";
import { liveVoiceThread } from "./LiveVoiceThreadSync";
import {
  liveVoiceThreadKey,
  startLiveVoice,
  stopLiveVoice,
  useLiveVoiceSnapshot,
} from "./liveVoice";

/** Live voice streams to a local transcription environment, which reports voice activity. */
const liveVoiceRouteAtom = Atom.make((get) => {
  const grant = get(voiceGrantAtom);
  if (!grant || grant.destination.kind !== "environment" || !isLiveAudioAvailable()) return null;
  const environmentId = grant.destination.environmentId;
  const prepared = get(voiceConnectionAtom(environmentId));
  return prepared ? { grant, environmentId, prepared } : null;
});

/** The thread header's Live voice toggle. The composer shows the running session's bar. */
export function useThreadLiveVoice(input: {
  readonly thread: ScopedThreadRef | null;
  /** False for threads this connection cannot operate. */
  readonly enabled: boolean;
  readonly running: boolean;
  readonly send: (text: string) => Promise<void>;
}) {
  const m = useMessages();
  const threadKey = input.thread ? scopedThreadKey(input.thread) : null;
  const route = useAtomValue(liveVoiceRouteAtom);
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
      setThreadComposerError(
        key,
        m(msg("Live voice needs an environment's speech model. Choose one in Settings → Voice.")),
      );
      return;
    }
    const { grant, environmentId, prepared } = route;
    void startLiveVoice({
      threadKey: key,
      prepared,
      environmentId,
      canSend: () => appAtomRegistry.get(voiceGrantAtom) === grant,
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
