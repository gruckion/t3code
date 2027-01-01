import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useEffect, useRef, type ReactNode } from "react";

import {
  forgetLiveVoiceThread,
  syncLiveVoiceThread,
  useLiveVoiceInterruption,
  useLiveVoiceSnapshot,
} from "../../speech/liveVoice";
import { useAssistantMessageText, useTimelineVisibleTurnItems } from "../../state/entities";

/** Tells a live voice session about its thread's replies, including the one still streaming. */
export function LiveVoiceThreadSync(props: {
  readonly threadKey: string;
  readonly threadRef: ScopedThreadRef | null;
  readonly running: boolean;
}) {
  const { threadKey } = props;
  const live = useLiveVoiceSnapshot(threadKey).state !== "off";
  const replies = useTimelineVisibleTurnItems(props.threadRef).flatMap(({ item }) =>
    item.type === "assistant_message" ? [item] : [],
  );
  const last = replies.at(-1);
  // Timeline items hold a streaming reply's text only once it settles.
  const streamingItemId = live && last?.streaming ? last.id : undefined;
  const streamedText = useAssistantMessageText(
    streamingItemId === undefined ? null : props.threadRef,
    streamingItemId,
  );
  const thread = {
    running: props.running,
    replies: replies.map((item) => ({
      id: item.messageId,
      markdown: item === last && streamedText !== null ? streamedText : item.text,
      streaming: item.streaming,
    })),
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- feeds the module-level live session, which speaks replies as they arrive
  useEffect(() => syncLiveVoiceThread(threadKey, thread));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drops the thread's last known replies once it leaves the screen
  useEffect(() => () => forgetLiveVoiceThread(threadKey), [threadKey]);
  return null;
}

/** How many top-level markdown blocks start before `offset`; blank lines separate blocks. */
function markdownBlocksBefore(markdown: string, offset: number) {
  let count = 0;
  let fenced = false;
  let afterBlank = true;
  let at = 0;
  for (const line of markdown.split("\n")) {
    if (at >= offset) break;
    const blank = line.trim() === "";
    if (!fenced && !blank && afterBlank) count++;
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    afterBlank = !fenced && blank;
    at += line.length + 1;
  }
  return count;
}

/** Dims the part of a reply a live session never read because the user talked over it. */
export function LiveVoiceUnread(props: {
  readonly threadKey: string;
  readonly messageId: string;
  readonly text: string;
  readonly children: ReactNode;
}) {
  const unreadFrom = useLiveVoiceInterruption(props.threadKey, props.messageId);
  const root = useRef<HTMLDivElement>(null);
  const { text } = props;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- dims the rendered blocks after the interruption, which only the DOM holds
  useEffect(() => {
    const markdown = root.current?.querySelector(".chat-markdown");
    if (unreadFrom === undefined || !markdown) return;
    const read = markdownBlocksBefore(text, unreadFrom);
    [...markdown.children].forEach((block, index) =>
      block.classList.toggle("opacity-45", index >= read),
    );
  }, [unreadFrom, text]);
  return (
    <div ref={root} className="contents">
      {props.children}
    </div>
  );
}
