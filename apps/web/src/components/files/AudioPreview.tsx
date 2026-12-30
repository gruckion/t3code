import {
  MicIcon,
  LoaderCircleIcon,
  PauseIcon,
  PlayIcon,
  XIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useGT } from "gt-react";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { audioMimeTypeFromExtension } from "@t3tools/shared/mediaPreview";

import { useStableCallback } from "~/hooks/useStableCallback";
import { ContextChip, ContextChipAction, ContextChipLabel } from "../ContextChip";
import { middleTruncateAttachmentName } from "../composerInlineChip";
import { cn } from "~/lib/utils";
import { waveformBars } from "./voiceWaveform";
import {
  activeVoicePhrase,
  fetchVoiceNote,
  nextVoiceSpeed,
  voiceNoteBars,
  type VoiceNote,
} from "@t3tools/client-runtime/voice-note";
import { MessageCopyButton } from "../chat/MessageCopyButton";
import { Spinner } from "../ui/spinner";

export const AudioPreviewUnmountContext = createContext<((audio: HTMLAudioElement) => void) | null>(
  null,
);

/**
 * Chromium has no AIFF demuxer, so a known audio extension does not make a file playable.
 * A declared alias the browser does not recognize (`audio/wave`) falls back to the extension.
 */
export function browserCanPlayAudio(file: { readonly name: string; readonly mimeType?: string }) {
  const mime = file.mimeType?.split(";", 1)[0]?.trim().toLowerCase();
  const audio = document.createElement("audio");
  if (mime?.startsWith("audio/") && audio.canPlayType(mime) !== "") return true;
  const type = audioMimeTypeFromExtension(file.name.slice(file.name.lastIndexOf(".")));
  return type === null ? !mime?.startsWith("audio/") : audio.canPlayType(type) !== "";
}

type AudioPreviewProps = {
  readonly src: string;
  readonly name: string;
  readonly revision?: string | null;
  readonly onError?: () => void;
  readonly compact?: boolean;
  readonly transcriptUrl?: string | undefined;
  readonly voice?:
    | { duration: number; peaks: number[] | undefined; remove: (() => void) | undefined }
    | undefined;
  readonly variant?: "chip" | "bubble";
  readonly failed?: boolean;
  readonly onOpen?: (() => void) | undefined;
  readonly onRetry?: () => void;
};

export function AudioPreview(props: AudioPreviewProps) {
  return props.compact ? (
    <AudioChip
      key={`${props.src.startsWith("blob:") ? props.src : (props.revision ?? props.src)}:${!!props.failed}`}
      {...props}
    />
  ) : (
    <StandardAudioPreview {...props} />
  );
}

function StandardAudioPreview(props: AudioPreviewProps) {
  const onUnmount = useContext(AudioPreviewUnmountContext);
  const audioRef = useStableCallback((audio: HTMLAudioElement | null) => {
    if (audio)
      return () => {
        onUnmount?.(audio);
        cancelDetachedAudio(audio);
      };
  });
  const [loadedSource, setLoadedSource] = useState<{ src: string; revision: string } | null>(null);
  const [playing, setPlaying] = useState(false);
  const revision = props.revision ?? null;
  // Changed files load once playback pauses.
  if (loadedSource !== null && loadedSource.revision !== revision && !playing) {
    setLoadedSource(revision === null ? null : { src: props.src, revision });
  }
  const src = loadedSource?.src ?? props.src;
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center p-6">
      <audio
        ref={audioRef}
        controls
        preload="metadata"
        src={src}
        aria-label={props.name}
        className="w-full max-w-xl"
        onLoadedMetadata={() => {
          if (revision !== null && loadedSource === null) setLoadedSource({ src, revision });
        }}
        onPlay={(event) => {
          pauseOtherAudio(event.currentTarget);
          setPlaying(true);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => {
          setPlaying(false);
          setLoadedSource(null);
          if (src === props.src) props.onError?.();
        }}
      />
    </div>
  );
}

let playingAudio: HTMLAudioElement | null = null;

// A module variable, not a document listener: a popped-out thread plays in its own document.
function pauseOtherAudio(audio: HTMLAudioElement) {
  if (playingAudio !== audio) playingAudio?.pause();
  playingAudio = audio;
}

// Removing an audio element pauses it but leaves its download open.
// React can reattach the ref in the same commit, so check once the commit has finished.
function cancelDetachedAudio(audio: HTMLAudioElement) {
  queueMicrotask(() => {
    if (audio.isConnected) return;
    if (playingAudio === audio) playingAudio = null;
    audio.removeAttribute("src");
    audio.load();
  });
}

function audioTime(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

function AudioChip(props: AudioPreviewProps) {
  const gt = useGT();
  const audio = useRef<HTMLAudioElement | null>(null);
  const onUnmount = useContext(AudioPreviewUnmountContext);
  const [playingSrc, setPlayingSrc] = useState<string | null>(null);
  const playing = playingSrc !== null;
  const src = playingSrc ?? props.src;
  const [readySrc, setReadySrc] = useState<string | null>(null);
  const ready = readySrc === src;
  const [duration, setDuration] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [rate, setRate] = useState(1);
  const [attempt, retry] = useState(0);
  const [note, setNote] = useState<VoiceNote | null | undefined>();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetch only after the visible attachment has a signed source, cancelling on recycle
  useEffect(() => {
    if (!props.transcriptUrl) return;
    const controller = new AbortController();
    void fetchVoiceNote(props.transcriptUrl, controller.signal, attempt).then(
      (result) => {
        if (!controller.signal.aborted) setNote(result);
      },
      () => {
        if (!controller.signal.aborted) setNote(null);
      },
    );
    return () => controller.abort();
  }, [props.transcriptUrl, attempt]);
  const audioRef = useStableCallback((element: HTMLAudioElement | null) => {
    audio.current = element;
    if (element)
      return () => {
        element.pause();
        onUnmount?.(element);
        cancelDetachedAudio(element);
        audio.current = null;
      };
  });
  const loading = !props.failed && !ready;
  const open = props.onOpen ?? (props.failed ? props.onRetry : undefined);
  const toggle = () => {
    if (props.failed) {
      open?.();
      return;
    }
    const element = audio.current;
    if (!element) return;
    if (!element.paused) element.pause();
    else {
      if (src) setPlayingSrc(src);
      void element.play().catch((error: unknown) => {
        if (element.paused) setPlayingSrc(null);
        if (!(error instanceof DOMException && error.name === "AbortError")) props.onError?.();
      });
    }
  };
  const player =
    props.src && !props.failed ? (
      <audio
        ref={audioRef}
        hidden
        preload="metadata"
        src={src}
        aria-label={props.name}
        onLoadedMetadata={(event) => {
          setReadySrc(src);
          const value = event.currentTarget.duration;
          setDuration(Number.isFinite(value) ? value : 0);
        }}
        onLoadedData={() => setReadySrc(src)}
        onCanPlay={() => setReadySrc(src)}
        onDurationChange={(event) => {
          const value = event.currentTarget.duration;
          setDuration(Number.isFinite(value) ? value : 0);
        }}
        onTimeUpdate={(event) => setElapsed(event.currentTarget.currentTime)}
        onPlay={(event) => {
          pauseOtherAudio(event.currentTarget);
          setPlayingSrc(src);
        }}
        onPause={() => setPlayingSrc(null)}
        onEnded={() => setPlayingSrc(null)}
        onError={() => {
          if (src === props.src) props.onError?.();
          else {
            setPlayingSrc(null);
            setReadySrc(null);
          }
        }}
      />
    ) : null;
  if (props.voice) {
    const total = duration || props.voice.duration;
    const position = elapsed >= total && !playing ? 0 : elapsed;
    const follow = Boolean(props.transcriptUrl);
    const bubble = follow || props.variant === "bubble";
    const remove = props.voice.remove;
    const bars = note?.peaks ?? props.voice.peaks;
    const barKeys = note ? voiceNoteBars : waveformBars;
    const selected = note && (position > 0 || playing) ? activeVoicePhrase(note, position) : -1;
    const Control = props.failed ? TriangleAlertIcon : playing ? PauseIcon : PlayIcon;
    const controls = (
      <span
        dir="ltr"
        onMouseDown={remove ? (event) => event.stopPropagation() : undefined}
        className={cn(
          "inline-flex max-w-full items-center gap-2.5 rounded-full align-middle font-medium select-none",
          follow
            ? "w-full gap-3 text-white"
            : bubble
              ? "w-60 bg-message-action py-2 pr-4 pl-2 text-message-action-foreground"
              : remove
                ? "mx-1 w-60 bg-info/10 py-1 pr-1.5 pl-1 text-info-foreground"
                : "w-full min-w-48 max-w-72",
        )}
      >
        {player}
        <button
          type="button"
          disabled={loading}
          onClick={toggle}
          className={cn(
            "flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full transition-transform active:scale-90 disabled:cursor-default",
            follow
              ? "size-10 bg-white text-voice-play"
              : bubble
                ? "bg-message-action-foreground text-message-action"
                : "bg-message-action text-message-action-foreground",
          )}
          aria-label={
            props.failed
              ? gt`Audio unavailable. Open the file or retry playback.`
              : playing
                ? gt`Pause recording`
                : gt`Play recording`
          }
        >
          <Control
            className={cn(
              follow ? "size-[21px]" : "size-4",
              !props.failed && "fill-current",
              !playing && !props.failed && "ml-0.5",
            )}
            aria-hidden
          />
        </button>
        <span
          className={cn(
            "relative flex h-8 min-w-0 flex-1 items-center justify-between rounded-sm has-focus-visible:outline-2",
            follow && "h-9 voice-waveform",
          )}
        >
          {barKeys.map((id, i) => (
            <span
              key={id}
              aria-hidden
              className={cn("rounded-full bg-current", follow ? "flex-1" : "w-[2%] max-w-[3px]")}
              style={{
                height: 3 + (bars?.[i] ?? 0) * (follow ? 30 : 23),
                opacity:
                  (!follow && position === 0) || i / barKeys.length < position / total
                    ? 1
                    : follow
                      ? 0.32
                      : 0.36,
              }}
            />
          ))}
          <input
            type="range"
            aria-label={gt`Recording playback position`}
            max={total}
            step={0.01}
            value={position}
            disabled={!ready}
            className="absolute inset-0 m-0 w-full cursor-pointer opacity-0"
            onKeyDown={(event) => {
              const player = audio.current;
              if (!player || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
                return;
              const delta = event.key === "ArrowRight" ? 5 : event.key === "ArrowLeft" ? -5 : 0;
              if (!delta) return;
              event.preventDefault();
              // Step from the shown position: a finished recording shows its start.
              player.currentTime = Math.max(0, Math.min(total, position + delta));
              setElapsed(player.currentTime);
            }}
            onChange={(event) => {
              if (!audio.current) return;
              audio.current.currentTime = event.target.valueAsNumber;
              setElapsed(audio.current.currentTime);
            }}
          />
        </span>
        <button
          type="button"
          onClick={() => {
            audio.current?.pause();
            open?.();
          }}
          disabled={!open}
          aria-label={gt`Audio preview`}
          className={cn(
            "shrink-0 cursor-pointer rounded-sm text-xs tabular-nums",
            follow && "font-mono font-normal text-voice-detail",
          )}
        >
          {props.failed
            ? gt`Unavailable`
            : follow
              ? `${audioTime(position)} / ${audioTime(Math.round(total))}`
              : audioTime(Math.max(1, Math.round(total - position)))}
        </button>
        {remove && (
          <button
            type="button"
            aria-label={gt`Discard recording`}
            className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-info/15"
            onClick={remove}
          >
            <XIcon className="size-4" />
          </button>
        )}
      </span>
    );
    if (!follow) return controls;
    return (
      <span className="flex w-[545px] max-w-full flex-col gap-3.5 voice-note px-4.75 py-4.25 text-white max-[480px]:p-3.5">
        {controls}
        {note ? (
          <span dir="auto" className="block voice-transcript font-normal whitespace-normal">
            {note.phrases.map((phrase, index) => (
              <span key={`${phrase.start}:${phrase.text}`}>
                {index > 0 ? " " : null}
                <span
                  role="button"
                  tabIndex={0}
                  aria-current={index === selected ? "true" : undefined}
                  className="cursor-pointer rounded-sm box-decoration-clone hover:underline focus-visible:outline-2 aria-[current=true]:bg-white/15 aria-[current=true]:text-white aria-[current=true]:ring-2 aria-[current=true]:ring-white/15"
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      event.currentTarget.click();
                    }
                  }}
                  onClick={() => {
                    const element = audio.current;
                    if (
                      !element ||
                      !ready ||
                      element.ownerDocument.getSelection()?.isCollapsed === false
                    )
                      return;
                    element.currentTime = phrase.start;
                    setElapsed(phrase.start);
                    if (element.paused) toggle();
                  }}
                >
                  {phrase.text}
                </span>
              </span>
            ))}
          </span>
        ) : note === null ? (
          <button
            type="button"
            className="self-start text-xs underline"
            onClick={() => {
              setNote(undefined);
              retry((value) => value + 1);
            }}
          >
            {gt`Transcript`} · {gt`Retry`}
          </button>
        ) : (
          <span className="text-sm text-white/85">{gt`Transcribing…`}</span>
        )}
        <span className="flex items-center gap-2 text-xs font-normal text-voice-detail">
          <MicIcon className="size-[17px]" strokeWidth={1.7} aria-hidden />
          {gt`Voice note`}
          <button
            type="button"
            aria-label={gt`Playback speed.`}
            className="ml-auto min-w-8 cursor-pointer rounded-full bg-white/10 px-1.5 py-0.75 font-semibold hover:bg-white/25"
            onClick={() => {
              const next = nextVoiceSpeed(rate);
              if (audio.current) audio.current.playbackRate = next;
              setRate(next);
            }}
          >
            {rate}×
          </button>
          {note && (
            <MessageCopyButton
              variant="media-action"
              size="icon-xs"
              className="ml-0.75 size-6.5"
              text={note.phrases.map((phrase) => phrase.text).join(" ")}
            />
          )}
        </span>
      </span>
    );
  }
  const actionLabel = props.failed
    ? props.onOpen
      ? gt`Audio unavailable. Open ${{ name: props.name }}`
      : gt`Audio unavailable. Retry ${{ name: props.name }}`
    : loading
      ? gt`Loading ${{ name: props.name }}`
      : playing
        ? gt`Pause ${{ name: props.name }}`
        : gt`Play ${{ name: props.name }}`;
  const Icon = props.failed
    ? TriangleAlertIcon
    : loading
      ? LoaderCircleIcon
      : playing
        ? PauseIcon
        : PlayIcon;

  return (
    <ContextChip
      kind="file"
      {...(props.failed ? { state: "invalid" as const } : {})}
      {...(props.variant === "bubble" ? { shape: "bubble" as const } : {})}
      className="relative isolate overflow-hidden"
      title={props.failed ? gt`Audio unavailable. Open the file or retry playback.` : props.name}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 -z-10 bg-(--context-chip-accent)/17"
        style={{ width: `${duration > 0 ? Math.min(100, (elapsed / duration) * 100) : 0}%` }}
      />
      <ContextChipAction
        className="ml-0 [&_svg]:size-[1em]"
        aria-label={actionLabel}
        disabled={loading}
        onClick={toggle}
      >
        {loading && props.src ? <Spinner aria-hidden /> : <Icon aria-hidden />}
      </ContextChipAction>
      <ContextChipLabel className={props.variant === "bubble" ? "flex-1" : "max-w-72"}>
        {open ? (
          <button
            type="button"
            dir="ltr"
            className="block max-w-full cursor-pointer truncate rounded-sm text-left focus-visible:outline-2 focus-visible:outline-foreground"
            onClick={open}
            aria-label={
              props.failed && !props.onOpen
                ? gt`Retry ${{ name: props.name }}`
                : gt`Preview ${{ name: props.name }}`
            }
          >
            {middleTruncateAttachmentName(props.name)}
          </button>
        ) : (
          middleTruncateAttachmentName(props.name)
        )}
      </ContextChipLabel>
      <span dir="ltr" className="shrink-0 self-baseline text-3xs text-current">
        {props.failed
          ? gt`Unavailable`
          : loading
            ? "..."
            : duration > 0
              ? elapsed > 0 || playing
                ? `${audioTime(elapsed)} / ${audioTime(duration)}`
                : audioTime(duration)
              : audioTime(elapsed)}
      </span>
      {player}
    </ContextChip>
  );
}
