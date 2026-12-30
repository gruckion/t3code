import { describe, expect, it } from "@effect/vitest";
import * as Option from "effect/Option";

import {
  decodeRenderAnswer,
  decodeWireAsk,
  decodeWireCommands,
  decodeWirePush,
  wireAction,
} from "./modUiWire.ts";

describe("mod UI wire", () => {
  it("decodes CLI pushes into T3's camelCase pushes", () => {
    const desktopBand = {
      surface: "desktop",
      component: "AbovePrompt",
      instance_id: "above-prompt",
    };
    const mobileBand = { surface: "mobile", component: "AbovePrompt", instance_id: "phone-band" };
    expect(
      decodeWirePush({ subtype: "ui_invalidate", instances: [desktopBand, mobileBand] }),
    ).toEqual(
      Option.some({
        type: "invalidate",
        instances: [{ component: "AbovePrompt", instanceId: "above-prompt" }],
      }),
    );
    // An entry Desktop cannot read makes the whole push name no instance.
    expect(
      decodeWirePush({ subtype: "ui_invalidate", instances: [desktopBand, "above-prompt"] }),
    ).toEqual(Option.some({ type: "invalidate" }));
    // So does a component Desktop never draws (Placed, Underlay...).
    const placed = { surface: "desktop", component: "Placed", instance_id: "row" };
    expect(decodeWirePush({ subtype: "ui_invalidate", instances: [desktopBand, placed] })).toEqual(
      Option.some({ type: "invalidate" }),
    );
    expect(
      decodeWirePush({ subtype: "ui_toast", plugin: "p", text: "a\u0007b", timeout_ms: 9000 }),
    ).toEqual(Option.some({ type: "toast", plugin: "p", text: "a b", timeoutMs: 9000 }));
    expect(decodeWirePush({ subtype: "ui_status", plugin: "p", text: "" })).toEqual(
      Option.some({ type: "status", plugin: "p", text: null }),
    );
    expect(
      decodeWirePush({ subtype: "ui_panes", panes: [], shown_id: "a", focus_requested_id: null }),
    ).toEqual(
      Option.some({
        type: "panes",
        roster: { panes: [], shownId: "a", focusedId: null, focusRequestedId: null },
      }),
    );
    expect(decodeWirePush({ subtype: "ui_unknown" })).toEqual(Option.none());
  });

  it("reads a commands_changed list as the session's slash commands", () => {
    expect(
      decodeWireCommands({
        subtype: "commands_changed",
        commands: [
          { name: "deploy", description: "Ship it", argumentHint: "<env>" },
          { name: "deploy" },
          { name: " ", description: "" },
        ],
      }),
    ).toEqual(
      Option.some({
        type: "commands",
        commands: [{ name: "deploy", description: "Ship it", input: { hint: "<env>" } }],
      }),
    );
    expect(decodeWireCommands({ subtype: "ui_toast" })).toEqual(Option.none());
  });

  it("drops a notification heading that only repeats the plugin's name", () => {
    expect(
      decodeWirePush({
        subtype: "ui_notify",
        plugin: "deploy",
        source: "watch",
        key: "build",
        title: "Deploy",
        text: "Build done",
        delay_ms: 5000,
        until_back: true,
      }),
    ).toEqual(
      Option.some({
        type: "notify",
        plugin: "deploy",
        source: "watch",
        key: "build",
        text: "Build done",
        delayMs: 5000,
        untilBack: true,
      }),
    );
    expect(decodeWirePush({ subtype: "ui_notify_cancel", source: "watch" })).toEqual(
      Option.some({ type: "notify_cancel", source: "watch" }),
    );
  });

  it("decodes a render answer and refuses a tree past the limits", () => {
    expect(decodeRenderAnswer({ tree: { type: "Text", children: ["hi"] } })).toEqual(
      Option.some({
        tree: { type: "Text", children: ["hi"] },
        props: {},
        rewritten: false,
        hooked: true,
      }),
    );
    const wide = { type: "Box", children: Array.from({ length: 2000 }, () => "x") };
    expect(decodeRenderAnswer({ tree: wide })).toEqual(Option.none());
  });

  it("defaults a prompt fill to replace", () => {
    expect(decodeWireAsk("ui_prompt_fill", { text: "x" })).toEqual(
      Option.some({ kind: "ui_prompt_fill", text: "x", mode: "replace" }),
    );
  });

  it("sends actions with snake_case keys", () => {
    expect(
      wireAction({
        subtype: "ui_input",
        plugin: "p",
        handle: 1,
        key: "name",
        component: "Pane",
        instanceId: "settings",
        kind: "submit",
        value: "v",
      }),
    ).toEqual({
      subtype: "ui_input",
      plugin: "p",
      handle: 1,
      key: "name",
      component: "Pane",
      instance_id: "settings",
      kind: "submit",
      value: "v",
    });
  });
});
