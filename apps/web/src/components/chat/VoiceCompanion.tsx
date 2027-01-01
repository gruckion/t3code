import {
  buildVoiceTimeline,
  subscribeVoiceMessages,
  voiceMessages,
  type LiveVoiceSnapshot,
} from "@t3tools/client-runtime/live-voice";
import { useGT } from "gt-react";
import { AudioLinesIcon, MinusIcon, Maximize2Icon, Minimize2Icon, XIcon } from "lucide-react";
import {
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Ref,
} from "react";
import { flushSync } from "react-dom";

import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { Button } from "../ui/button";
import { ScrollToEndButton } from "./TimelineOverlays";
import { VoiceWorkBlock } from "./VoiceWorkBlock";

export interface VoiceCompanionHandle {
  /** Restores a minimized transcript. */
  expand: () => void;
  /** Opens every work block, with as much room as the workspace has. */
  showWork: () => void;
}

export function VoiceCompanion({
  ref,
  threadKey,
  snapshot,
  speakerMuted,
  onDismiss,
}: {
  ref?: Ref<VoiceCompanionHandle | null>;
  threadKey: string;
  snapshot: LiveVoiceSnapshot;
  speakerMuted: boolean;
  /** Closes the saved transcript. Absent during a call. */
  onDismiss: (() => void) | undefined;
}) {
  const gt = useGT();
  const [size, setSize] = useState<"small" | "normal" | "large" | number>("normal");
  const collapsed = size === "small";
  // Work blocks start folded, or open after Show work. `toggled` holds the ones that differ.
  const [work, setWork] = useState<{ open: boolean; toggled: ReadonlySet<string> }>({
    open: false,
    toggled: new Set(),
  });
  const [readingBack, setReadingBack] = useState(false);
  const transcript = useRef<HTMLDivElement>(null);
  const scrollToEnd = () => {
    transcript.current?.scrollTo({ top: 0 });
    setReadingBack(false);
  };
  useImperativeHandle(ref, () => ({
    expand: () => setSize((current) => (current === "small" ? "normal" : current)),
    showWork: () => {
      setSize("large");
      setWork({ open: true, toggled: new Set() });
      scrollToEnd();
    },
  }));
  const panel = useRef<HTMLElement>(null);
  const transcriptId = useId();
  const dragOrigin = useRef<number | null>(null);
  const [{ compact, max }, setBounds] = useState({ compact: 0, max: 0 });
  const auto = size === "normal";
  const messages = useSyncExternalStore(subscribeVoiceMessages, () => voiceMessages(threadKey));
  const timeline = buildVoiceTimeline(
    messages,
    snapshot.delegateActivity,
    snapshot.investigating === true && snapshot.state !== "off",
  );
  const isOpen = (id: string) => work.open !== work.toggled.has(id);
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
    setWork(({ open, toggled }) => {
      const next = new Set(toggled);
      if (!next.delete(id)) next.add(id);
      return { open, toggled: next };
    });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the transcript above the composer controls as the workspace changes size
  useLayoutEffect(() => {
    const card = panel.current;
    const body = transcript.current;
    const view = card?.ownerDocument.defaultView;
    if (collapsed || !card || !body || !view) return;
    const workspace = card.closest("[data-chat-workspace-drop-target]");
    const overlay = card.closest("[data-chat-composer-overlay]");
    const measure = () => {
      const rect = body.getBoundingClientRect();
      const top = Math.max(0, workspace?.getBoundingClientRect().top ?? 0);
      // The composer is bottom anchored. Only the space above the card can be added.
      const max = Math.max(0, Math.floor(rect.height + card.getBoundingClientRect().top - top - 8));
      const compact = auto ? Math.round(rect.height) : 0;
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
  }, [auto, collapsed]);

  const min = Math.min(max, timeline.length ? 28 : 0);
  const requested = typeof size === "number" ? size : size === "large" ? max : compact;
  const height = Math.max(min, Math.min(requested, max));
  const resize = (next: number) => setSize(next >= max ? "large" : Math.max(min, next));
  // Some calls never report audio buffer events, so the transcript also marks speech.
  const speaking = snapshot.assistantPlaying ?? snapshot.state === "speaking";
  const waveform =
    speaking && !speakerMuted ? (
      <span
        ref={observeVisibleAnimation}
        aria-hidden
        className="pointer-events-none mx-0.5 flex size-5 items-center justify-center gap-0.5 text-foreground"
      >
        {[10, 16, 20, 14, 8].map((height, index) => (
          <span
            key={height}
            className="w-0.5 rounded-full bg-current motion-safe:animate-voice-connect"
            style={{ height, animationDuration: "700ms", animationDelay: `-${index * 175}ms` }}
          />
        ))}
      </span>
    ) : (
      <AudioLinesIcon aria-hidden className="mx-1 size-4" />
    );
  return (
    <aside ref={panel} aria-label={gt`Live voice`} className="relative text-sm text-foreground">
      <div className="grid min-h-7 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center text-xs font-medium text-muted-foreground">
        <div className="flex items-center gap-1 -ml-2">
          {!collapsed && (
            <Button
              type="button"
              variant="ghost-muted"
              size="xs"
              aria-label={gt`Show less`}
              onClick={() => {
                setSize("small");
                setReadingBack(false);
              }}
            >
              <MinusIcon aria-hidden />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost-muted"
            size="xs"
            aria-label={size === "large" ? gt`Show less` : gt`Show more`}
            onClick={() => setSize(collapsed || size === "large" ? "normal" : "large")}
          >
            {size === "large" ? <Minimize2Icon aria-hidden /> : <Maximize2Icon aria-hidden />}
          </Button>
        </div>
        {collapsed ? (
          <span className="text-muted-foreground/70">{waveform}</span>
        ) : (
          <div
            role="separator"
            tabIndex={0}
            aria-label={gt`Live voice`}
            aria-controls={transcriptId}
            aria-orientation="horizontal"
            aria-valuemin={min}
            aria-valuemax={max}
            aria-valuenow={height}
            className="flex h-7 w-16 cursor-ns-resize touch-none items-center justify-center rounded-full text-muted-foreground/50 select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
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
              resize(Math.round(dragOrigin.current - event.clientY));
            }}
            onLostPointerCapture={() => {
              dragOrigin.current = null;
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowUp") resize(height + 24);
              else if (event.key === "ArrowDown") resize(height - 24);
              else if (event.key === "Home") resize(min);
              else if (event.key === "End") resize(max);
              else return;
              event.preventDefault();
              event.stopPropagation();
            }}
          >
            <span className="h-0.5 w-3 rounded-full bg-current" />
            {waveform}
            <span className="h-0.5 w-3 rounded-full bg-current" />
          </div>
        )}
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
