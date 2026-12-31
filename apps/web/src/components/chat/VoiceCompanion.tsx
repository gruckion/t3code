import {
  subscribeVoiceMessages,
  voiceMessages,
  type LiveVoiceSnapshot,
} from "@t3tools/client-runtime/live-voice";
import { useGT } from "gt-react";
import { AudioLinesIcon, BrainIcon, MinusIcon, Maximize2Icon, Minimize2Icon } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { Button } from "../ui/button";

export function VoiceCompanion({
  threadKey,
  snapshot,
  onOpenAstra,
}: {
  threadKey: string;
  snapshot: LiveVoiceSnapshot;
  onOpenAstra: () => void;
}) {
  const gt = useGT();
  const [size, setSize] = useState<"small" | "normal" | "large" | number>("normal");
  const collapsed = size === "small";
  const panel = useRef<HTMLElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const transcriptId = useId();
  const dragOrigin = useRef<number | null>(null);
  const [{ compact, max }, setBounds] = useState({ compact: 0, max: 0 });
  const auto = size === "normal";
  const model = "Astra";
  const messages = useSyncExternalStore(subscribeVoiceMessages, () => voiceMessages(threadKey));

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

  const min = Math.min(max, messages.length ? 40 : 0);
  const requested = typeof size === "number" ? size : size === "large" ? max : compact;
  const height = Math.max(min, Math.min(requested, max));
  const resize = (next: number) => setSize(next >= max ? "large" : Math.max(min, next));
  return (
    <aside
      ref={panel}
      aria-label={gt`Live voice`}
      style={{ backgroundColor: "rgb(from var(--card) r g b / 1)" }}
      className="relative mx-1 mb-2 rounded-2xl border border-border/60 bg-card px-4 py-3 text-sm text-foreground"
    >
      {!collapsed && (
        <div
          role="separator"
          tabIndex={0}
          aria-label={gt`Live voice`}
          aria-controls={transcriptId}
          aria-orientation="horizontal"
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={height}
          className="absolute inset-x-4 -top-1.5 mx-auto flex h-5 max-w-32 cursor-ns-resize touch-none items-center justify-center rounded-full text-muted-foreground/50 select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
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
          <span className="h-1 w-10 rounded-full bg-current" />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
        <AudioLinesIcon className="size-4" />
        {gt`Live voice`}
        <div className="flex items-center gap-1 -my-1">
          {!collapsed && (
            <Button
              type="button"
              variant="ghost-muted"
              size="xs"
              aria-label={gt`Show less`}
              onClick={() => setSize("small")}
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
        <div className="ml-auto -mr-2 -my-1">
          <Button
            type="button"
            variant="ghost-muted"
            size="xs"
            onClick={onOpenAstra}
            aria-live="polite"
          >
            {snapshot.investigating && <BrainIcon aria-hidden />}
            {model}
            {snapshot.investigating && <> · {gt`thinking…`}</>}
          </Button>
        </div>
      </div>
      {!collapsed && (
        <div
          ref={transcript}
          id={transcriptId}
          style={{
            height: auto ? undefined : height,
            maxHeight: auto ? `min(10rem, 28dvh, ${max}px)` : max,
          }}
          className="mt-2 flex flex-col-reverse gap-2 overflow-y-auto overscroll-contain select-text empty:mt-0"
        >
          {messages
            .slice()
            .reverse()
            .map((message) => (
              <div
                key={message.id}
                className={
                  message.role === "user"
                    ? "max-w-[90%] shrink-0 self-end rounded-2xl bg-muted px-3 py-1.5 wrap-anywhere"
                    : "max-w-[95%] shrink-0 self-start py-1 wrap-anywhere"
                }
              >
                {message.text}
              </div>
            ))}
        </div>
      )}
    </aside>
  );
}
