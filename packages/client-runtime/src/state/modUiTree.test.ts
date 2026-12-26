import type { ModUiNode } from "@t3tools/contracts/modUi";
import { describe, expect, it } from "vite-plus/test";

import { modMenuPluginRows } from "./modUiTree.ts";

describe("modMenuPluginRows", () => {
  it("adds each Button and safe Link of the ex-menu answer as a menu row", () => {
    const tree: ModUiNode = {
      type: "Box",
      props: { flexDirection: "column" },
      children: [
        {
          type: "Button",
          props: { key: "fix", label: "Start a fix Adds to the prompt" },
          press: { plugin: "ex-menu", handle: 3 },
          split: { label: "Start a fix", detail: "Adds to the prompt" },
        },
        {
          type: "Link",
          props: { href: "https://github.com/o/r/issues/1#new_comment_field" },
          children: ["Comment on the issue"],
        },
        { type: "Link", props: { href: "javascript:alert(1)" }, children: ["Unsafe"] },
      ],
    };
    expect(modMenuPluginRows(tree)).toEqual([
      {
        label: "Start a fix",
        detail: "Adds to the prompt",
        act: { press: { plugin: "ex-menu", handle: 3, key: "fix" } },
      },
      {
        label: "Comment on the issue",
        act: { href: "https://github.com/o/r/issues/1#new_comment_field" },
      },
    ]);
  });

  it("adds nothing for a tree with only the engine's own menu", () => {
    expect(modMenuPluginRows({ type: "engine", ref: 1 })).toEqual([]);
  });
});
