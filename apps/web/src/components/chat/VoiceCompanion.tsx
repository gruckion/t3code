import {
  buildVoiceTimeline,
  subscribeVoiceMessages,
  voiceActivity,
  voiceMessages,
  type LiveVoiceSnapshot,
} from "@t3tools/client-runtime/live-voice";
import { useGT } from "gt-react";
import { AudioLinesIcon, XIcon } from "lucide-react";
import {
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Ref,
} from "react";
import { flushSync } from "react-dom";

import { useMediaQuery } from "~/hooks/useMediaQuery";
import { liveVoicePlayback } from "~/speech/liveVoice";
import { followPlayback } from "~/speech/playbackBars";
import { Button } from "../ui/button";
import { ScrollToEndButton } from "./TimelineOverlays";
import { VoiceWorkBlock } from "./VoiceWorkBlock";

/** Two lines. Dragging to half of this closes the transcript instead of leaving a clipped line. */
const MIN_TRANSCRIPT_HEIGHT = 48;

export interface VoiceCompanionHandle {
  /** Restores a minimized transcript. */
  expand: () => void;
}

export function VoiceCompanion({
  ref,
  threadKey,
  snapshot,
  speakerMuted,
  playback = liveVoicePlayback,
  onDismiss,
}: {
  ref?: Ref<VoiceCompanionHandle | null>;
  threadKey: string;
  snapshot: LiveVoiceSnapshot;
  speakerMuted: boolean;
  /** The assistant's audio that the grip follows. */
  playback?: (threadKey: string) => MediaStream | null;
  /** Closes the saved transcript. Absent during a call. */
  onDismiss: (() => void) | undefined;
}) {
  const gt = useGT();
  const [size, setSize] = useState<"small" | "normal" | "large" | number>("normal");
  const collapsed = size === "small";
  const [work, setWork] = useState<ReadonlySet<string>>(() => new Set());
  const [readingBack, setReadingBack] = useState(false);
  const transcript = useRef<HTMLDivElement>(null);
  const scrollToEnd = () => {
    transcript.current?.scrollTo({ top: 0 });
    setReadingBack(false);
  };
  useImperativeHandle(ref, () => ({
    expand: () => setSize((current) => (current === "small" ? "normal" : current)),
  }));
  const panel = useRef<HTMLElement>(null);
  const transcriptId = useId();
  const dragOrigin = useRef<number | null>(null);
  const [{ compact, max }, setBounds] = useState({ compact: 0, max: 0 });
  const auto = size === "normal";
  const workHistory = useSyncExternalStore(subscribeVoiceMessages, () => voiceActivity(threadKey));
  const messages = useSyncExternalStore(subscribeVoiceMessages, () => voiceMessages(threadKey));
  const timeline = buildVoiceTimeline(
    messages,
    workHistory.length ? workHistory : snapshot.delegateActivity,
    snapshot.investigating === true && snapshot.state !== "off",
  );
  const isOpen = (id: string) => work.has(id);
  const readingWork = timeline.some((row) => row.kind === "work" && isOpen(row.id));

  /** The transcript is pinned to its end, so a row that grows would push its own header away. */
  const toggleInPlace = (header: HTMLElement, toggle: () => void) => {
    const body = transcript.current;
    if (!body) return toggle();
    const offset = () => header.getBoundingClientRect().top - body.getBoundingClientRect().top;
    const before = offset();
    flushSync(toggle);
    body.scrollTop += offset() - before;
  };
  const toggleWork = (id: string) =>
    setWork((previous) => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the transcript above the composer controls as the workspace changes size
  useLayoutEffect(() => {
    const card = panel.current;
    const view = card?.ownerDocument.defaultView;
    if (!card || !view) return;
    const workspace = card.closest("[data-chat-workspace-drop-target]");
    const overlay = card.closest("[data-chat-composer-overlay]");
    const measure = () => {
      const bodyHeight = transcript.current?.getBoundingClientRect().height ?? 0;
      const top = Math.max(0, workspace?.getBoundingClientRect().top ?? 0);
      // The composer is bottom anchored. Only the space above the card can be added.
      const max = Math.max(
        0,
        Math.floor(
          Math.min(bodyHeight + card.getBoundingClientRect().top, view.innerHeight) - top - 8,
        ),
      );
      const compact = auto ? Math.round(bodyHeight) : 0;
      setBounds((old) => (old.compact === compact && old.max === max ? old : { compact, max }));
    };
    measure();
    const observer = new view.ResizeObserver(measure);
    observer.observe(card);
    if (workspace) observer.observe(workspace);
    if (overlay) observer.observe(overlay);
    view.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      view.removeEventListener("resize", measure);
    };
  }, [auto]);

  const requested = typeof size === "number" ? size : size === "large" ? max : compact;
  const height = collapsed ? 0 : Math.min(requested, max);
  const collapse = () => {
    setSize("small");
    setReadingBack(false);
  };
  const toggle = () =>
    collapsed
      ? resize(Math.round((panel.current?.ownerDocument.defaultView?.innerHeight ?? max) * 0.45))
      : collapse();
  const resize = (next: number) => {
    if (next <= MIN_TRANSCRIPT_HEIGHT / 2) return collapse();
    const open = Math.max(MIN_TRANSCRIPT_HEIGHT, next);
    setSize(open >= max ? "large" : open);
  };
  const grip = useRef<SVGSVGElement>(null);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const followVoice = snapshot.state !== "off" && !speakerMuted && !reducedMotion;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves the grip with the call's audio, without a React render
  useEffect(() => {
    if (!followVoice || !grip.current) return;
    return followPlayback(grip.current, () => playback(threadKey));
  }, [followVoice, playback, threadKey]);
  return (
    <aside ref={panel} aria-label={gt`Live voice`} className="relative text-sm text-foreground">
      <div className="grid min-h-7 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center text-xs font-medium text-muted-foreground">
        <div
          role="separator"
          tabIndex={0}
          aria-label={gt`Live voice`}
          aria-controls={collapsed ? undefined : transcriptId}
          aria-orientation="horizontal"
          aria-valuemin={0}
          aria-valuemax={max}
          aria-valuenow={height}
          className="col-start-2 flex h-7 w-16 cursor-ns-resize touch-none items-center justify-center rounded-full text-muted-foreground/50 select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            dragOrigin.current = height + event.clientY;
          }}
          onPointerMove={(event) => {
            if (
              dragOrigin.current === null ||
              !event.currentTarget.hasPointerCapture(event.pointerId)
            )
              return;
            const next = Math.round(dragOrigin.current - event.clientY);
            if (next !== height) resize(next);
          }}
          onLostPointerCapture={() => {
            dragOrigin.current = null;
          }}
          onDoubleClick={toggle}
          onKeyDown={(event) => {
            if (event.key === "Enter") toggle();
            else if (event.key === "ArrowUp") resize(Math.max(MIN_TRANSCRIPT_HEIGHT, height + 24));
            else if (event.key === "ArrowDown") resize(height - 24);
            else if (event.key === "Home") collapse();
            else if (event.key === "End") resize(max);
            else return;
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          <span className="h-0.5 w-3 rounded-full bg-current" />
          <AudioLinesIcon
            aria-hidden
            ref={grip}
            className="voice-grip pointer-events-none mx-1 size-4"
          />
          <span className="h-0.5 w-3 rounded-full bg-current" />
        </div>
        <div className="flex min-w-0 items-center justify-end -mr-2">
          {onDismiss && (
            <Button
              type="button"
              variant="ghost-muted"
              size="xs"
              aria-label={gt`Dismiss`}
              onClick={onDismiss}
            >
              <XIcon aria-hidden />
            </Button>
          )}
        </div>
      </div>
      <span role="status" className="sr-only">
        {snapshot.investigating && gt`Thinking…`}
      </span>
      {!collapsed && (
        <div className="relative">
          <div
            ref={transcript}
            id={transcriptId}
            style={{
              height: auto ? undefined : height,
              maxHeight: auto
                ? `min(${readingWork ? "20rem, 40dvh" : "5rem, 20dvh"}, ${max}px)`
                : max,
            }}
            // Reversed, so the browser keeps the end in view until the reader scrolls up.
            className="flex flex-col-reverse overflow-y-auto overscroll-contain select-text"
            onScroll={(event) => setReadingBack(event.currentTarget.scrollTop < -32)}
          >
            <div className="flex shrink-0 flex-col gap-1">
              {timeline.length === 0 && onDismiss ? (
                <p className="text-muted-foreground">{gt`No messages yet`}</p>
              ) : null}
              {timeline.map((row) =>
                row.kind === "work" ? (
                  <VoiceWorkBlock
                    key={row.id}
                    work={row}
                    expanded={isOpen(row.id)}
                    onToggle={() => toggleWork(row.id)}
                    toggleInPlace={toggleInPlace}
                  />
                ) : (
                  <div
                    key={row.id}
                    className={
                      row.message.role === "user"
                        ? "min-w-0 max-w-[80%] shrink-0 self-end rounded-xl bg-message px-2.5 py-1 wrap-anywhere text-message-foreground"
                        : "max-w-[95%] shrink-0 self-start py-0.5 whitespace-pre-line wrap-anywhere"
                    }
                  >
                    {row.message.text}
                  </div>
                ),
              )}
            </div>
          </div>
          {readingBack && height >= 120 ? (
            <ScrollToEndButton summary={null} bottom={0} onScrollToEnd={scrollToEnd} />
          ) : null}
        </div>
      )}
    </aside>
  );
}
