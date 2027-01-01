import { expect, it } from "vite-plus/test";
import { mSource } from "gt-react-native";
import { voiceWorkActivity } from "./voiceWorkActivity";

it("expands a tool row only for its safe result and never looks up the owning thread", () => {
  const tool = { id: "1", kind: "tool", text: "inspect_thread" } as const;
  const running = voiceWorkActivity({ ...tool, status: "running" }, mSource, "en");
  expect(running).toMatchObject({ live: true, canExpand: false, fetchesDetail: false });
  expect(running?.getCopyText()).toBe("inspect_thread");

  for (const [status, outcome] of [
    ["completed", "success"],
    ["failed", "failure"],
  ] as const) {
    const settled = voiceWorkActivity({ ...tool, status, detail: "2 threads" }, mSource, "en");
    expect(settled).toMatchObject({
      id: running?.id,
      status: outcome,
      live: false,
      canExpand: true,
      fetchesDetail: false,
      projectedItem: { sourceThreadId: "voice-work", item: { input: "2 threads" } },
    });
    expect(settled?.getFullDetail()).toBe("2 threads");
    expect(settled?.projectedItem.item).not.toHaveProperty("output");
  }
});
