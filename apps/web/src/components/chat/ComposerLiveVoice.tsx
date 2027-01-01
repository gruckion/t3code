import { MessageId } from "@t3tools/contracts/baseSchemas";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { fetchVoiceTranscript } from "@t3tools/client-runtime/live-voice";
import { getEnvironmentSpeechStreamUrl } from "@t3tools/client-runtime/voice-input";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { useGT } from "gt-react";
import { use, useEffect } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { newMessageId } from "~/lib/utils";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { registerCommands } from "../../shortcuts/dispatcher";
import {
  registerLiveVoiceStarter,
  setLiveVoiceMuted,
  toggleVoiceSpeaker,
  useVoiceSpeakerMuted,
  startLiveVoice,
  type LiveVoiceCallback,
  stopLiveVoice,
  liveVoiceThreadKey,
} from "../../speech/liveVoice";
import { runEnvironmentSpeech } from "../../speech/runEnvironmentSpeech";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { DEFAULT_INTERACTION_MODE } from "../../types";
import { toastManager } from "../ui/toast";
import { BackgroundThreadContext, HiddenThreadContext } from "./backgroundThread";
import { isSideChatShortcutTarget } from "./useChatShortcuts";

import * as Option from "effect/Option";
import { usePreparedConnection } from "../../state/session";
export function useComposerLiveVoice(input: {
  readonly threadRef: ScopedThreadRef;

  readonly active: boolean;
  readonly enabled: boolean;
  readonly runtimeMode: RuntimeMode;
  readonly sendDraft: ((text: string) => void) | undefined;
}) {
  const gt = useGT();
  const threadKey = scopedThreadKey(input.threadRef);
  const prepared = Option.getOrNull(usePreparedConnection(input.threadRef.environmentId));
  const sendVoiceMessage = useOrchestrationCommand(threadEnvironment.sendVoiceMessage, {
    reportFailure: false,
  });
  const { active } = input;
  const speakerMuted = useVoiceSpeakerMuted();
  const available = input.enabled && !!prepared;
  const startCall = useStableCallback((callback?: LiveVoiceCallback) => {
    if (!available || !prepared) return;
    const { threadRef, runtimeMode } = input;
    startLiveVoice({
      callback,
      threadKey,
      prepared,
      send: async (text, voiceId, voiceMode = "auto") => {
        if (input.sendDraft) {
          if (voiceMode !== "auto") return "failed";
          input.sendDraft(text);
          return "submitted";
        }
        const result = await sendVoiceMessage({
          environmentId: threadRef.environmentId,
          input: {
            threadId: threadRef.threadId,
            voiceMode,
            message: {
              messageId: voiceId ? MessageId.make(voiceId) : newMessageId(),
              role: "user",
              text,
              attachments: [],
            },
            runtimeMode,
            interactionMode: DEFAULT_INTERACTION_MODE,
            createdAt: new Date().toISOString(),
          },
        });
        if (result._tag === "Failure") throw squashAtomCommandFailure(result);
        return result.value;
      },
      onError: (message) =>
        toastManager.add({ type: "error", title: gt`Live voice stopped`, description: message }),
    });
  });
  const start = useStableCallback(() => startCall());
  const toggle = useStableCallback(() => {
    if (liveVoiceThreadKey() === threadKey) stopLiveVoice();
    else start();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- offers this composer's thread to the command palette while it can start a session
  useEffect(
    () => (available ? registerLiveVoiceStarter(threadKey, startCall) : undefined),
    [available, threadKey, startCall],
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases the microphone when the composer moves to another thread or unmounts
  useEffect(
    () => () => {
      if (liveVoiceThreadKey() === threadKey) stopLiveVoice();
    },
    [threadKey],
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases the microphone when the page is left
  useEffect(() => {
    if (!active) return;
    window.addEventListener("pagehide", stopLiveVoice);
    return () => window.removeEventListener("pagehide", stopLiveVoice);
  }, [active]);

  const hiddenThread = use(HiddenThreadContext);
  const embedded = use(BackgroundThreadContext);
  const view = useOwnerWindow();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the live voice shortcut with the command registry while the composer is shown
  useEffect(() => {
    if (hiddenThread) return;
    return registerCommands(
      { "composer.liveVoice": toggle },
      { view, when: (event) => isSideChatShortcutTarget(event.target) === embedded },
    );
  }, [embedded, hiddenThread, toggle, view]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Escape ends a live session from anywhere on the page
  useEffect(() => {
    if (!active || hiddenThread) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      stopLiveVoice();
    };
    view.addEventListener("keydown", onKeyDown);
    return () => view.removeEventListener("keydown", onKeyDown);
  }, [hiddenThread, active, view]);

  return {
    start: available && !active ? start : undefined,
    loadTranscript() {
      if (!available || !prepared || liveVoiceThreadKey() === threadKey) return;
      fetchVoiceTranscript(threadKey, (signal) =>
        runEnvironmentSpeech(getEnvironmentSpeechStreamUrl(prepared), { signal }),
      );
    },
    speakerMuted,
    toggleVoiceSpeaker,
    setLiveVoiceMuted,
    stopLiveVoice,
  };
}
