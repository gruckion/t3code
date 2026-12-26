import type { ModUiNode } from "@t3tools/contracts/modUi";
import { describe, expect, it } from "vite-plus/test";

import {
  agentRowIsDrawn,
  agentRowShape,
  hasEngine,
} from "@t3tools/client-runtime/state/mod-ui-tree";

import { MOD_SURFACES } from "./surfaces";

describe("BesidePrompt surface", () => {
  it("lays the answer's Box cells along the gutter foot and draws floats in their cell", () => {
    // t3-sites-all's C21 answer: one cell whose Box floats above the gutter.
    const answer: ModUiNode = {
      type: "Box",
      children: [
        {
          type: "Box",
          children: [
            {
              type: "Box",
              props: { position: "absolute", anchor: "above", bottom: 0, right: 0, paddingX: 1 },
              children: [{ type: "Text", children: ["[t3-sites C21 BesidePrompt]"] }],
            },
          ],
        },
        "loose text is not a cell",
      ],
    };
    expect(MOD_SURFACES.BesidePrompt.shapeTree(answer)).toEqual({
      type: "Box",
      props: { flexDirection: "row", alignItems: "flex-end", columnGap: 1, height: "100%" },
      children: [
        {
          type: "Box",
          children: [
            {
              type: "Box",
              props: { paddingX: 1 },
              children: [{ type: "Text", children: ["[t3-sites C21 BesidePrompt]"] }],
            },
          ],
        },
      ],
    });
  });

  it("sends Desktop's props for the gutter", () => {
    expect(
      MOD_SURFACES.BesidePrompt.propsOf(
        { bodyColumns: 31, bodyRows: 20, offset: 0 },
        { isWorking: true },
      ),
    ).toEqual({ maxColumns: 31, floatRows: 14, floatColumns: 31, isWorking: true, view: {} });
  });
});

describe("hasEngine", () => {
  it("finds an engine slot inside a mod's frame", () => {
    expect(
      hasEngine({
        type: "Box",
        children: [
          { type: "Text", children: ["[t3-sites C01 AskUserQuestion]"] },
          { type: "engine", ref: 1 },
        ],
      }),
    ).toBe(true);
    expect(hasEngine({ type: "Box", children: [{ type: "Text", children: ["no slot"] }] })).toBe(
      false,
    );
  });
});

describe("AgentRow surface", () => {
  it("draws the engine slot as the row's words, drops buttons and flattens links", () => {
    const answer: ModUiNode = {
      type: "Box",
      children: [
        { type: "Text", children: ["[mark] "] },
        { type: "engine", ref: 1 },
        {
          type: "Button",
          props: { key: "stop", label: "Stop" },
          press: { plugin: "t3-sites", handle: 1 },
        },
        { type: "Link", props: { href: "https://example.com" }, children: [" docs"] },
      ],
    };
    expect(agentRowShape("Fix the tests")(answer)).toEqual({
      type: "Text",
      children: [
        {
          type: "Box",
          children: [
            { type: "Text", children: ["[mark] "] },
            "Fix the tests",
            "",
            { type: "Text", children: [" docs"] },
          ],
        },
      ],
    });
  });

  it("counts a row as drawn only when the mod adds words of its own", () => {
    expect(agentRowIsDrawn({ type: "engine", ref: 1 })).toBe(false);
    expect(
      agentRowIsDrawn({ type: "Box", children: [{ type: "Text", children: ["[mark]"] }] }),
    ).toBe(true);
  });
});
