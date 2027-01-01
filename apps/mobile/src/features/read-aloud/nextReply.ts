import type { ThreadFeedEntry } from "@t3tools/client-runtime/work-log/thread-feed";

/**
 * The finished assistant reply after message `messageId`, for reading on from it; null when none
 * is there yet. Only replies in `shown` count, so text folded away in a run is not read.
 */
export function nextReadAloudReply(
  feed: ReadonlyArray<ThreadFeedEntry>,
  shown: ReadonlyArray<{ readonly id: string }>,
  messageId: string,
) {
  // Looked up in the whole feed: the reply just read can have been folded away meanwhile.
  const index = feed.findIndex(
    (entry) => entry.type === "message" && entry.message.id === messageId,
  );
  if (index === -1) return null;
  const shownIds = new Set(shown.map((entry) => entry.id));
  for (const entry of feed.slice(index + 1)) {
    if (
      entry.type === "message" &&
      entry.message.role === "assistant" &&
      !entry.message.streaming &&
      entry.message.text.trim() &&
      shownIds.has(entry.id)
    )
      return entry.message;
  }
  return null;
}
