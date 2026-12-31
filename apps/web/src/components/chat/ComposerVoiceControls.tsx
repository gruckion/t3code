import type { LiveVoiceSnapshot } from "@t3tools/client-runtime/live-voice";
import { useGT } from "gt-react";
import { MicIcon, MicOffIcon, Volume2Icon, VolumeXIcon, XIcon } from "lucide-react";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export function ComposerVoiceControls(props: {
  snapshot: LiveVoiceSnapshot;
  speakerMuted: boolean;
  toggleVoiceSpeaker(): void;
  setLiveVoiceMuted(muted: boolean): void;
  stopLiveVoice(): void;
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
      <SharedTooltipTrigger
        label={gt`End live voice (Esc)`}
        render={
          <Button
            type="button"
            size="icon-pill"
            variant="contrast"
            aria-label={gt`End live voice`}
            onClick={props.stopLiveVoice}
            className="ms-1.5"
          />
        }
      >
        {state === "preparing" ? (
          <span
            aria-hidden="true"
            className="absolute -inset-1 rounded-full border-2 border-transparent border-t-foreground/70 motion-safe:animate-spin"
          />
        ) : null}
        <XIcon />
      </SharedTooltipTrigger>
    </div>
  );
}
