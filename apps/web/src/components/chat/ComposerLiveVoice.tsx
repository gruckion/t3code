import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { LiveVoiceSnapshot } from "@t3tools/client-runtime/live-voice";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { ResolvedKeybindingsConfig, RuntimeMode, ScopedThreadRef } from "@t3tools/contracts";
import { resolveSpeechVocabulary } from "@t3tools/shared/speech";
import { useGT } from "gt-react";
import { AudioLinesIcon, MicIcon, MicOffIcon, XIcon } from "lucide-react";
import { use, useEffect } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { newMessageId } from "~/lib/utils";
import { useClientSettings } from "../../hooks/useSettings";
import { shortcutLabelForCommand } from "../../keybindings";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { registerCommands } from "../../shortcuts/dispatcher";
import {
  registerLiveVoiceStarter,
  setLiveVoiceMuted,
  startLiveVoice,
  stopLiveVoice,
  liveVoiceThreadKey,
  useLiveVoiceLevel,
  useLiveVoiceSnapshot,
} from "../../speech/liveVoice";
import { useVoiceTranscriptionDestination } from "../../speech/useEnvironmentSpeechInput";
import { bindAudioGrant } from "../../speech/voiceConsent";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { DEFAULT_INTERACTION_MODE } from "../../types";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import { BackgroundThreadContext, HiddenThreadContext } from "./backgroundThread";
import { isSideChatShortcutTarget } from "./useChatShortcuts";
import { VoiceWaveform } from "./VoiceInputPill";

/**
 * Hands-free conversation with the composer's thread. Needs a local transcription environment,
 * which reports the voice activity the loop turns on.
 */
export function useComposerLiveVoice(input: {
  readonly threadRef: ScopedThreadRef;
  /** False for drafts and threads this connection cannot operate. */
  readonly enabled: boolean;
  readonly runtimeMode: RuntimeMode;
  readonly projectName: string | null | undefined;
  readonly keybindings: ResolvedKeybindingsConfig;
}) {
  const gt = useGT();
  const threadKey = scopedThreadKey(input.threadRef);
  const destination = useVoiceTranscriptionDestination();
  const settings = useClientSettings();
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const snapshot = useLiveVoiceSnapshot(threadKey);
  const { prepared, environmentId, grantId } = destination;
  const available =
    input.enabled &&
    prepared !== null &&
    environmentId !== null &&
    grantId !== null &&
    destination.cloudProvider === undefined &&
    destination.device !== true;

  const start = useStableCallback(() => {
    if (!available || !prepared || !environmentId || !grantId) {
      toastManager.add({
        type: "error",
        title: gt`Live voice needs local transcription`,
        description: gt`Choose an environment's speech model in Settings → Voice.`,
      });
      return;
    }
    const { threadRef, runtimeMode } = input;
    startLiveVoice({
      threadKey,
      prepared,
      environmentId,
      canSend: bindAudioGrant(grantId),
      transcriptionOptions: () => {
        const { speechCustomWords, speechHints } = resolveSpeechVocabulary({
          personal: settings.speechCustomWords,
          project: [],
          hints: input.projectName ? [input.projectName] : [],
        });
        return {
          speechLanguage: settings.speechLanguage,
          speechTranslateToEnglish: settings.speechTranslateToEnglish,
          speechCustomWords,
          ...(speechHints.length > 0 ? { speechHints } : {}),
          speechRemoveFillerWords: settings.speechRemoveFillerWords,
          speechSilenceFiltering: settings.speechSilenceFiltering,
        };
      },
      readAloudSettings: () => settings.readAloud,
      send: async (text) => {
        const result = await startTurn({
          environmentId: threadRef.environmentId,
          input: {
            threadId: threadRef.threadId,
            message: { messageId: newMessageId(), role: "user", text, attachments: [] },
            runtimeMode,
            interactionMode: DEFAULT_INTERACTION_MODE,
            // A message said while the agent works waits for its turn to end.
            dispatchMode: "queue",
            createdAt: new Date().toISOString(),
          },
        });
        if (result._tag === "Failure") throw squashAtomCommandFailure(result);
      },
      onError: (message) =>
        toastManager.add({ type: "error", title: gt`Live voice stopped`, description: message }),
    });
  });
  const toggle = useStableCallback(() => {
    if (liveVoiceThreadKey() === threadKey) stopLiveVoice();
    else start();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- offers this composer's thread to the command palette while it can start a session
  useEffect(
    () => (available ? registerLiveVoiceStarter(threadKey, start) : undefined),
    [available, threadKey, start],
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
    if (snapshot.state === "off") return;
    window.addEventListener("pagehide", stopLiveVoice);
    return () => window.removeEventListener("pagehide", stopLiveVoice);
  }, [snapshot.state]);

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
    if (snapshot.state === "off" || hiddenThread) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      stopLiveVoice();
    };
    view.addEventListener("keydown", onKeyDown);
    return () => view.removeEventListener("keydown", onKeyDown);
  }, [hiddenThread, snapshot.state, view]);

  return {
    available,
    active: snapshot.state !== "off",
    snapshot,
    toggle,
    shortcutLabel: shortcutLabelForCommand(input.keybindings, "composer.liveVoice", {
      context: { terminalFocus: false, terminalOpen: false },
    }),
  };
}

export function LiveVoiceButton(props: {
  shortcutLabel: string | null;
  disabled: boolean;
  onStart(): void;
}) {
  const gt = useGT();
  const label = gt`Start live voice`;
  return (
    <SharedTooltipTrigger
      label={props.shortcutLabel ? `${label} (${props.shortcutLabel})` : label}
      render={
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={label}
          disabled={props.disabled}
          onPointerDown={(event) => event.preventDefault()}
          onClick={props.onStart}
          className="shrink-0"
        />
      }
    >
      <AudioLinesIcon />
    </SharedTooltipTrigger>
  );
}

function LiveVoiceLevel() {
  return <VoiceWaveform level={useLiveVoiceLevel()} />;
}

/** Takes the composer's place while live voice runs: level, what the user says, mute, end. */
export function LiveVoiceBar(props: { snapshot: LiveVoiceSnapshot; onEnd(): void }) {
  const gt = useGT();
  const { state, transcript, muted } = props.snapshot;
  const heard = transcript.committed + transcript.tentative;
  const status =
    state === "speaking"
      ? gt`Speaking… talk to interrupt`
      : state === "working"
        ? gt`Working…`
        : muted
          ? gt`Muted`
          : gt`Listening`;
  return (
    <div
      data-live-voice-bar="true"
      className="flex min-h-14 items-center gap-2 px-3 py-2"
      role="status"
      aria-live="polite"
    >
      <div className="w-16 shrink-0">{muted ? null : <LiveVoiceLevel />}</div>
      <div className="min-w-0 flex-1 text-sm">
        {heard ? (
          <p className="line-clamp-2 break-words">
            <span>{transcript.committed}</span>
            <span className="text-muted-foreground">{transcript.tentative}</span>
          </p>
        ) : (
          <p className="flex items-center gap-2 text-muted-foreground">
            {state === "working" ? <Spinner aria-hidden size="sm" tone="muted" /> : null}
            {status}
          </p>
        )}
      </div>
      <SharedTooltipTrigger
        label={muted ? gt`Unmute` : gt`Mute`}
        render={
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={muted ? gt`Unmute` : gt`Mute`}
            aria-pressed={muted}
            onClick={() => setLiveVoiceMuted(!muted)}
            className="shrink-0"
          />
        }
      >
        {muted ? <MicOffIcon /> : <MicIcon />}
      </SharedTooltipTrigger>
      <SharedTooltipTrigger
        label={gt`End live voice (Esc)`}
        render={
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={gt`End live voice`}
            onClick={props.onEnd}
            className="shrink-0"
          />
        }
      >
        <XIcon />
      </SharedTooltipTrigger>
    </div>
  );
}
