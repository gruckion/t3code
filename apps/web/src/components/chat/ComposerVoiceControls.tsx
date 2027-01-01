import {
  micNudge,
  type LiveVoiceSnapshot,
  type LiveVoiceState,
} from "@t3tools/client-runtime/live-voice";
import { useGT } from "gt-react";
import { BrainIcon, MicIcon, MicOffIcon, PhoneIcon, Volume2Icon, VolumeXIcon } from "lucide-react";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { cn } from "~/lib/utils";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { MessageBrainIcon } from "../Icons";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { composerFloatingLayerProps } from "./composerEventScope";
import { HoldAction } from "./HoldAction";

/** Starts a call, cancels one that is connecting, and ends one that is ready. */
export function LiveVoiceButton({
  state,
  thinking = false,
  onShowTranscript,
  className,
  ...props
}: Omit<ComponentProps<"button">, "children"> & {
  state: LiveVoiceState;
  /** The call is looking something up. Only shown while the call is ready. */
  thinking?: boolean;
  onShowTranscript: (() => void) | undefined;
}) {
  const gt = useGT();
  const phase = state === "off" ? "idle" : state === "preparing" ? "connecting" : "ready";
  const button = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const hasMenu = phase === "ready" && onShowTranscript !== undefined;
  // A call that ends under its open menu must not reopen it on the next call.
  if (menuOpen && !hasMenu) setMenuOpen(false);
  return (
    <>
      <HoldAction onHold={hasMenu ? () => setMenuOpen(true) : onShowTranscript}>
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
              ref={button}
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
          {phase !== "idle" && (
            <svg
              ref={observeVisibleAnimation}
              viewBox="0 0 32 32"
              fill="none"
              aria-hidden="true"
              // Paused rather than removed, so the dashes fade out where they stopped.
              className={cn(
                "absolute inset-0 size-full transition-opacity duration-300 [--animate-spin:spin_3s_linear_infinite] motion-safe:visible-animate-spin motion-reduce:transition-none",
                phase === "connecting" || thinking
                  ? "opacity-100"
                  : "opacity-0 will-change-auto! [animation-play-state:paused]!",
              )}
            >
              <circle
                cx="16"
                cy="16"
                r="14.75"
                pathLength="80"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeDasharray="5 5"
              />
            </svg>
          )}
          {phase !== "ready" ? (
            <svg
              ref={phase === "connecting" ? observeVisibleAnimation : undefined}
              className={phase === "connecting" ? "motion-safe:animate-voice-connect" : undefined}
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M3 10v4M9 3v18M15 7v10M21 10v4"
                stroke="currentColor"
                strokeWidth="2.7"
                strokeLinecap="round"
              />
            </svg>
          ) : (
            <>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -inset-[3px] rounded-full border-2 border-voice-play/60"
              />
              <PhoneIcon
                className={cn(
                  "absolute size-4 fill-current transition-[opacity,rotate,scale] duration-300 ease-out motion-reduce:transition-none",
                  thinking ? "rotate-[225deg] scale-50 opacity-0" : "rotate-[135deg]",
                )}
                aria-hidden="true"
              />
              <BrainIcon
                className={cn(
                  "absolute size-4 transition-[opacity,rotate,scale] duration-300 ease-out motion-reduce:transition-none",
                  !thinking && "-rotate-90 scale-50 opacity-0",
                )}
                aria-hidden="true"
              />
            </>
          )}
        </SharedTooltipTrigger>
      </HoldAction>
      {hasMenu ? (
        // Outside HoldAction, which would take presses on the menu for holds on the button.
        // Not modal, so a tap on the button still ends the call while the menu is open.
        <Menu open={menuOpen} onOpenChange={setMenuOpen} modal={false}>
          <MenuPopup
            anchor={button}
            side="top"
            sideOffset={8}
            align="end"
            {...composerFloatingLayerProps}
          >
            <MenuItem onClick={onShowTranscript}>
              <MessageBrainIcon />
              {gt`Transcript`}
            </MenuItem>
          </MenuPopup>
        </Menu>
      ) : null}
    </>
  );
}

export function ComposerVoiceControls(props: {
  snapshot: LiveVoiceSnapshot;
  speakerMuted: boolean;
  toggleVoiceSpeaker(): void;
  setLiveVoiceMuted(muted: boolean): void;
}) {
  const gt = useGT();
  const { state, muted, mutedSpeechAt } = props.snapshot;
  const mutedIcon = useRef<SVGSVGElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Play and cancel the DOM animation when the local microphone detects speech.
  useEffect(() => {
    if (
      !mutedSpeechAt ||
      Date.now() - mutedSpeechAt > micNudge.duration ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const motion = mutedIcon.current?.animate(
      micNudge.frames.map(({ offset, rotation }) => ({
        offset,
        transform: "rotate(" + rotation + ")",
        easing: "ease-in-out",
      })),
      micNudge.duration,
    );
    return () => motion?.cancel();
  }, [mutedSpeechAt]);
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
        {muted ? <MicOffIcon ref={mutedIcon} className="origin-[50%_67%]" /> : <MicIcon />}
      </SharedTooltipTrigger>
    </div>
  );
}
