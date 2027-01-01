import { MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadFeedEntry } from "@t3tools/client-runtime/work-log/thread-feed";
import { expect, it } from "vite-plus/test";
import { nextReadAloudReply } from "./nextReply";

const at = "2027-01-01T00:00:00.000Z";
const message = (id: string, role: "user" | "assistant", text: string, streaming = false) =>
  ({
    type: "message",
    id: `row-${id}`,
    createdAt: at,
    message: {
      id: MessageId.make(id),
      role,
      text,
      streaming,
      runId: null,
      attachments: [],
      visibility: "local",
      sourceThreadId: ThreadId.make("thread"),
      createdAt: at,
      updatedAt: at,
    },
  }) satisfies ThreadFeedEntry;

it("reads on through finished, shown replies and then stops", () => {
  const feed: ThreadFeedEntry[] = [
    message("first", "assistant", "First."),
    message("question", "user", "And then?"),
    { type: "activity-group", id: "tools", createdAt: at, runId: null, activities: [] },
    message("blank", "assistant", " \n"),
    message("folded", "assistant", "Checking."),
    message("second", "assistant", "Second."),
    message("streaming", "assistant", "Thir", true),
  ];
  const shown = feed.filter((entry) => entry.id !== "row-folded");
  expect(nextReadAloudReply(feed, shown, "first")?.id).toBe("second");
  // The reply just read can have been folded away while it played.
  expect(nextReadAloudReply(feed, shown, "folded")?.id).toBe("second");
  expect(nextReadAloudReply(feed, shown, "second")).toBeNull();
  expect(nextReadAloudReply(feed, shown, "gone")).toBeNull();
});
