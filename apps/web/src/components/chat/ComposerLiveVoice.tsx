import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { LiveVoiceSnapshot } from "@t3tools/client-runtime/live-voice";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { useGT } from "gt-react";
import { MicIcon, MicOffIcon, XIcon } from "lucide-react";
import { use, useEffect } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { newMessageId } from "~/lib/utils";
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

import * as Option from "effect/Option";
import { usePreparedConnection } from "../../state/session";
export function useComposerLiveVoice(input: {
  readonly threadRef: ScopedThreadRef;

  readonly enabled: boolean;
  readonly runtimeMode: RuntimeMode;
  readonly sendDraft: ((text: string) => void) | undefined;
}) {
  const gt = useGT();
  const threadKey = scopedThreadKey(input.threadRef);
  const prepared = Option.getOrNull(usePreparedConnection(input.threadRef.environmentId));
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const snapshot = useLiveVoiceSnapshot(threadKey);
  const available = input.enabled && !!prepared;
  const start = useStableCallback(() => {
    if (!available || !prepared) return;
    const { threadRef, runtimeMode } = input;
    startLiveVoice({
      threadKey,
      prepared,
      send: async (text) => {
        if (input.sendDraft) return input.sendDraft(text);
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

  return { active: snapshot.state !== "off", snapshot, start: available ? start : undefined };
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
    state === "preparing"
      ? gt`Getting the live voice model ready…`
      : state === "speaking"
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
            {state === "working" || state === "preparing" ? (
              <Spinner aria-hidden size="sm" tone="muted" />
            ) : null}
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
