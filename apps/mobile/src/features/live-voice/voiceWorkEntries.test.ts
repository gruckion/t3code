import { expect, it } from "vite-plus/test";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { deriveThreadFeedPresentation } from "@t3tools/client-runtime/work-log/thread-feed";
import { mSource } from "gt-react-native";
import { createThreadFeedGrouping } from "../threads/pending-thread-feed";
import { createVoiceWorkEntries } from "./voiceWorkEntries";

it("keeps work in order and read-only through tool updates, even when message and tool ids overlap", () => {
  const thread = ThreadId.make("voice-work:env:owner");
  const group = createThreadFeedGrouping();
  const entries = createVoiceWorkEntries(thread, mSource, "en");
  const request = { id: "1", kind: "request", text: "Check progress" } as const;
  const rows = (status: string) => {
    const feed = entries([
      request,
      { id: "1", kind: "tool", status, text: "inspect_thread" },
      { id: "1", kind: "response", text: "**Done**" },
    ]);
    return group(deriveThreadFeedPresentation(feed, null, new Set()), { unfoldedFeed: feed });
  };
  const live = rows("running");
  expect(live.map((row) => row.type)).toEqual(["message", "activity-group", "message"]);
  expect(new Set(live.map((row) => row.id)).size).toBe(3);
  expect(live[0]).toMatchObject({
    message: { role: "user", text: "Check progress", visibility: "synthetic" },
  });
  expect(live[1]).toMatchObject({
    activities: [{ live: true, canExpand: false, fetchesDetail: false }],
  });
  expect(live[2]).toMatchObject({
    message: { role: "assistant", text: "**Done**", visibility: "synthetic" },
    terminalAssistant: true,
  });
  for (const [status, outcome] of [
    ["completed", "success"],
    ["failed", "failure"],
  ] as const) {
    const settled = rows(status);
    expect(settled.map((row) => row.id)).toEqual(live.map((row) => row.id));
    expect(settled[0]).toBe(live[0]);
    const row = settled[1];
    if (row?.type !== "activity-group") throw new Error("Expected tool row");
    expect(row.activities[0]).toMatchObject({
      status: outcome,
      live: false,
      canExpand: false,
      fetchesDetail: false,
    });
    expect(row.activities[0]?.getCopyText()).toBe("inspect_thread");
    expect(row.activities[0]?.getFullDetail()).toBeNull();
    expect(row.activities[0]?.projectedItem.item).not.toHaveProperty("output");
  }
});
