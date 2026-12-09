import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { msg } from "gt-react-native";
import { useEffect } from "react";

import { m } from "../../i18n/messages";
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

export function useComposerLiveVoice(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  /** False for drafts and threads this connection cannot operate. */
  readonly enabled: boolean;
  readonly running: boolean;
  readonly send: (text: string) => Promise<void>;
}) {
  const threadRef = { environmentId: input.environmentId, threadId: input.threadId };
  const threadKey = scopedThreadKey(threadRef);
  const route = useAtomValue(liveVoiceRouteAtom);
  const readAloudSettings = useReadAloudSettings();
  const snapshot = useLiveVoiceSnapshot(threadKey);
  const available = input.enabled && route !== null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases the microphone when the composer moves to another thread or unmounts
  useEffect(
    () => () => {
      if (liveVoiceThreadKey() === threadKey) stopLiveVoice();
    },
    [threadKey],
  );

  const start = () => {
    if (!route) {
      setThreadComposerError(
        threadKey,
        m(msg("Live voice needs an environment's speech model. Choose one in Settings → Voice.")),
      );
      return;
    }
    const { grant, environmentId, prepared } = route;
    void startLiveVoice({
      threadKey,
      prepared,
      environmentId,
      canSend: () => appAtomRegistry.get(voiceGrantAtom) === grant,
      readAloudSettings: () => readAloudSettings,
      // Replies already in the thread are not read; only those that arrive during the session.
      thread: liveVoiceThread(
        appAtomRegistry.get(environmentThreadDetails.threadAtom(threadRef)),
        input.running,
      ),
      send: input.send,
      onError: (message) => setThreadComposerError(threadKey, message),
    });
  };

  return {
    available,
    threadKey,
    threadRef,
    active: snapshot.state !== "off",
    snapshot,
    start,
    stop: stopLiveVoice,
  };
}
