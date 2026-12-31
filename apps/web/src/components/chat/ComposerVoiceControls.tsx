import type { LiveVoiceSnapshot, LiveVoiceState } from "@t3tools/client-runtime/live-voice";
import { useGT } from "gt-react";
import { MicIcon, MicOffIcon, PhoneIcon, Volume2Icon, VolumeXIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { HoldAction } from "./HoldAction";

/** Starts a call, cancels one that is connecting, and ends one that is ready. */
export function LiveVoiceButton({
  state,
  onShowTranscript,
  className,
  ...props
}: Omit<ComponentProps<"button">, "children"> & {
  state: LiveVoiceState;
  onShowTranscript: (() => void) | undefined;
}) {
  const gt = useGT();
  const phase = state === "off" ? "idle" : state === "preparing" ? "connecting" : "ready";
  return (
    <HoldAction onHold={onShowTranscript}>
      <SharedTooltipTrigger
        label={
          phase === "idle"
            ? gt`Start live voice`
            : phase === "connecting"
              ? gt`Stop live voice`
              : gt`End live voice (Esc)`
        }
        render={
          <button
            type="button"
            data-live-voice={phase}
            aria-label={
              phase === "idle"
                ? gt`Start live voice`
                : phase === "connecting"
                  ? gt`Stop live voice`
                  : gt`End live voice`
            }
            aria-busy={phase === "connecting" || undefined}
            className={cn(
              "relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-voice-play text-white shadow-xs outline-none inset-shadow-control-highlight hover:brightness-110 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white active:inset-shadow-control-pressed active:shadow-none [&_svg]:pointer-events-none",
              className,
            )}
            {...props}
          />
        }
      >
        {phase === "idle" ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M3 10v4M9 3v18M15 7v10M21 10v4"
              stroke="currentColor"
              strokeWidth="2.7"
              strokeLinecap="round"
            />
          </svg>
        ) : phase === "connecting" ? (
          <Spinner size="md" aria-hidden="true" />
        ) : (
          <>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-[3px] rounded-full border-2 border-voice-play/60"
            />
            <PhoneIcon className="size-4 rotate-[135deg] fill-current" aria-hidden="true" />
          </>
        )}
      </SharedTooltipTrigger>
    </HoldAction>
  );
}

export function ComposerVoiceControls(props: {
  snapshot: LiveVoiceSnapshot;
  speakerMuted: boolean;
  toggleVoiceSpeaker(): void;
  setLiveVoiceMuted(muted: boolean): void;
}) {
  const gt = useGT();
  const { state, muted } = props.snapshot;
  const speaker = props.speakerMuted ? gt`Unmute speaker` : gt`Mute speaker`;
  const microphone = muted ? gt`Unmute microphone` : gt`Mute microphone`;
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
    <div className="flex shrink-0 items-center gap-0.5 text-muted-foreground">
      <span role="status" className="sr-only">
        {status}
      </span>
      <SharedTooltipTrigger
        label={speaker}
        render={
          <Button
            type="button"
            size="icon-sm"
            variant="ghost-muted"
            aria-label={speaker}
            aria-pressed={props.speakerMuted}
            onClick={props.toggleVoiceSpeaker}
          />
        }
      >
        {props.speakerMuted ? <VolumeXIcon /> : <Volume2Icon />}
      </SharedTooltipTrigger>
      <SharedTooltipTrigger
        label={microphone}
        render={
          <Button
            type="button"
            size="icon-sm"
            variant="ghost-muted"
            aria-label={microphone}
            aria-pressed={muted}
            onClick={() => props.setLiveVoiceMuted(!muted)}
          />
        }
      >
        {muted ? <MicOffIcon /> : <MicIcon />}
      </SharedTooltipTrigger>
    </div>
  );
}
