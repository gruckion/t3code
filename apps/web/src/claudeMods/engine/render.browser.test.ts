import { describe, expect, it, vi } from "vite-plus/test";

import { drawTree, type EngineHandlers } from "./render";

const press = { plugin: "plan-progress", handle: 3 };
const handlers = (): EngineHandlers => ({ press: vi.fn(), input: vi.fn(), select: vi.fn() });

describe("drawTree", () => {
  it("draws Box and Text with Desktop's cell units and colours", () => {
    const drawn = drawTree(
      {
        type: "Box",
        props: { flexDirection: "row", width: 10, paddingX: 1 },
        children: [{ type: "Text", props: { color: "green", bold: true }, children: ["done"] }],
      },
      handlers(),
    );
    const box = drawn.root;
    expect(box?.tagName).toBe("DIV");
    expect(box?.getAttribute("style")).toContain("width:10ch");
    expect(box?.hasAttribute("data-engine-row")).toBe(true);
    const text = box?.querySelector("span");
    expect(text?.textContent).toBe("done");
    expect(text?.getAttribute("style")).toContain("font-weight");
  });

  it("routes a Button press with its plugin, handle and key", () => {
    const routes = handlers();
    const drawn = drawTree(
      { type: "Button", props: { key: "close:1", label: "Close", hotkey: "x" }, press },
      routes,
    );
    const button = drawn.root;
    expect(button?.getAttribute("data-press-key")).toBe("close:1");
    expect(button?.getAttribute("data-press-hotkey")).toBe("x");
    expect(button?.querySelector("[data-press-label]")?.textContent).toBe("Close");
    button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(routes.press).toHaveBeenCalledWith({
      plugin: "plan-progress",
      handle: 3,
      key: "close:1",
    });
  });

  it("reports an Input's change and submit", () => {
    const routes = handlers();
    const form = drawTree(
      { type: "Input", props: { key: "name", label: "Name", submitLabel: "Save" }, press },
      routes,
    ).root;
    document.body.append(form ?? document.createElement("div"));
    const field = form?.querySelector("input");
    if (!(field instanceof HTMLInputElement) || !(form instanceof HTMLFormElement)) {
      throw new Error("the Input drew no form field");
    }
    field.value = "Ada";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    form.requestSubmit();
    expect(routes.input).toHaveBeenNthCalledWith(1, {
      ...press,
      key: "name",
      kind: "change",
      value: "Ada",
    });
    expect(routes.input).toHaveBeenNthCalledWith(2, {
      ...press,
      key: "name",
      kind: "submit",
      value: "Ada",
    });
    form.remove();
  });

  it("leaves Markdown to the host as a named slot and keeps only the first Shader", () => {
    const drawn = drawTree(
      {
        type: "fragment",
        shader: { ir: { first: true }, values: [1] },
        children: [
          { type: "Markdown", props: { text: "**hi**" } },
          { type: "fragment", shader: { ir: { first: false } } },
        ],
      },
      handlers(),
    );
    expect(drawn.leaves).toHaveLength(1);
    expect(drawn.root?.querySelector("slot")?.getAttribute("name")).toBe(drawn.leaves[0]?.slot);
    expect(drawn.shader).toEqual({ ir: { first: true }, values: [1] });
  });
});
