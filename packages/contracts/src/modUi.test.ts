import { describe, expect, it } from "@effect/vitest";

import { MOD_UI_MAX_DEPTH, MOD_UI_MAX_NODES, normalizeModUiTree } from "./modUi.ts";

const press = { plugin: "plan-progress", handle: 7 };

describe("normalizeModUiTree", () => {
  it("keeps the elements Desktop draws and their children", () => {
    expect(
      normalizeModUiTree({
        type: "Box",
        props: { flexDirection: "column" },
        children: [
          "plain",
          { type: "Text", props: { bold: true }, children: ["Bar"] },
          { type: "Button", props: { key: "close", label: "x" }, press },
        ],
      }),
    ).toEqual({
      type: "Box",
      props: { flexDirection: "column" },
      children: [
        "plain",
        { type: "Text", props: { bold: true }, children: ["Bar"] },
        { type: "Button", props: { key: "close", label: "x" }, press },
      ],
    });
  });

  it("turns an invalid node into a fragment that keeps its children", () => {
    expect(
      normalizeModUiTree({ type: "Marquee", children: [{ type: "Text", children: ["kept"] }] }),
    ).toEqual({ type: "fragment", children: [{ type: "Text", children: ["kept"] }] });
  });

  it("blanks a Link href that is not http(s)", () => {
    const unsafe = normalizeModUiTree({
      type: "Link",
      props: { href: "javascript:alert(1)" },
      children: ["text"],
    });
    expect(unsafe).toEqual({ type: "Link", props: { href: "" }, children: ["text"] });
  });

  it("renames the wire's Client owner and refuses a Client with children", () => {
    const client = {
      type: "Client",
      props: { key: "chart", module: "chart" },
      client: { plugin: "charts" },
    };
    expect(normalizeModUiTree(client)).toEqual({
      type: "Client",
      props: { key: "chart", module: "chart" },
      owner: { plugin: "charts" },
    });
    expect(normalizeModUiTree({ ...client, children: ["x"] })).toEqual({
      type: "fragment",
      children: ["x"],
    });
  });

  it("refuses the whole tree past Desktop's node and depth limits", () => {
    const wide = { type: "Box", children: Array.from({ length: MOD_UI_MAX_NODES }, () => "x") };
    expect(normalizeModUiTree(wide)).toBeNull();
    let deep: unknown = "leaf";
    for (let depth = 0; depth < MOD_UI_MAX_DEPTH; depth += 1)
      deep = { type: "Box", children: [deep] };
    expect(normalizeModUiTree(deep)).toBeNull();
  });
});
