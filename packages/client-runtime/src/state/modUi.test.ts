import { EMPTY_MOD_UI_PANE_ROSTER } from "@t3tools/contracts/modUi";
import { describe, expect, it } from "@effect/vitest";

import { applyModUiPush, EMPTY_MOD_UI_VIEW } from "./modUi.ts";

describe("applyModUiPush", () => {
  it("starts from the snapshot and asks every surface to redraw", () => {
    const view = applyModUiPush(EMPTY_MOD_UI_VIEW, {
      type: "snapshot",
      serving: true,
      panes: EMPTY_MOD_UI_PANE_ROSTER,
      statuses: [{ plugin: "p", text: "ok" }],
    });
    expect(view.serving).toBe(true);
    expect(view.statuses).toEqual([{ plugin: "p", text: "ok" }]);
    expect(view.invalidation).toEqual({ seq: 1 });
  });

  it("replaces a plugin's status line and clears it on null", () => {
    const set = applyModUiPush(EMPTY_MOD_UI_VIEW, { type: "status", plugin: "p", text: "a" });
    const changed = applyModUiPush(set, { type: "status", plugin: "p", text: "b" });
    expect(changed.statuses).toEqual([{ plugin: "p", text: "b" }]);
    expect(applyModUiPush(changed, { type: "status", plugin: "p", text: null }).statuses).toEqual(
      [],
    );
  });

  it("names the sites an invalidation asks to redraw", () => {
    const view = applyModUiPush(EMPTY_MOD_UI_VIEW, {
      type: "invalidate",
      instances: [{ component: "ToolUse", instanceId: "toolu_1" }],
    });
    expect(view.invalidation).toEqual({
      seq: 1,
      instances: [{ component: "ToolUse", instanceId: "toolu_1" }],
    });
    expect(applyModUiPush(view, { type: "invalidate" }).invalidation).toEqual({ seq: 2 });
  });

  it("forgets everything when the CLI stops serving", () => {
    const serving = applyModUiPush(EMPTY_MOD_UI_VIEW, { type: "serving", serving: true });
    const toasted = applyModUiPush(serving, { type: "toast", plugin: "p", text: "hi" });
    const stopped = applyModUiPush(toasted, { type: "serving", serving: false });
    expect(stopped.serving).toBe(false);
    expect(stopped.toasts).toEqual([]);
  });
});
