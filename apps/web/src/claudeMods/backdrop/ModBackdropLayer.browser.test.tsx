import type { ModUiNode } from "@t3tools/contracts/modUi";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import sky from "../shader/fixtures/sky.shader.json";
import { ModShader } from "../shader/ModShader";
import { ModBackdropLayer } from "./ModBackdropLayer";

// A grey square that slides across a slightly darker ground: it moves, and never flashes.
const SLIDING: ModUiNode = {
  type: "Svg",
  props: {
    alt: "Sliding square",
    source:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><rect width="100" height="60" fill="#707070"/><rect width="20" height="20" y="20" fill="#808080"><animate attributeName="x" from="0" to="80" dur="2s" repeatCount="indefinite"/></rect></svg>',
  },
};

const layerOf = () => document.querySelector<HTMLElement>("body > [data-engine-backdrop]");
const shownCanvas = () => {
  const layer = layerOf();
  return layer === null ? null : layer.querySelector<HTMLCanvasElement>(":scope > canvas");
};

// The test browser draws WebGL in SwiftShader, which Desktop will not read frames with, so the
// reads name a hardware GPU here.
function nameHardwareGpu(): Disposable {
  const getParameter = WebGL2RenderingContext.prototype.getParameter;
  const spy = vi
    .spyOn(WebGL2RenderingContext.prototype, "getParameter")
    .mockImplementation(function (this: WebGL2RenderingContext, name: GLenum) {
      const value: unknown = getParameter.call(this, name);
      return typeof value === "string" && /swiftshader/i.test(value) ? "ANGLE (Test GPU)" : value;
    });
  return { [Symbol.dispose]: () => spy.mockRestore() };
}

function askReducedMotion(): Disposable {
  const matchMedia = window.matchMedia.bind(window);
  const spy = vi.spyOn(window, "matchMedia").mockImplementation((query): MediaQueryList => {
    const list = matchMedia(query);
    if (query !== "(prefers-reduced-motion: reduce)") return list;
    return {
      matches: true,
      media: query,
      onchange: null,
      addEventListener: list.addEventListener.bind(list),
      removeEventListener: list.removeEventListener.bind(list),
      addListener: list.addListener.bind(list),
      removeListener: list.removeListener.bind(list),
      dispatchEvent: list.dispatchEvent.bind(list),
    };
  });
  return { [Symbol.dispose]: () => spy.mockRestore() };
}

function markGlass(): Disposable {
  document.documentElement.setAttribute("data-engine-glass", "");
  return {
    [Symbol.dispose]: () => document.documentElement.removeAttribute("data-engine-glass"),
  };
}

function renderLayer() {
  return render(
    <ModBackdropLayer
      tree={SLIDING}
      sceneName="test/sliding"
      plugin="test"
      onBackdropClick={() => {}}
      composer={() => undefined}
    />,
  );
}

describe("ModBackdropLayer", () => {
  it("plays a moving Svg through the flash hold, frame after frame", async () => {
    using _gpu = nameHardwareGpu();
    await using _screen = await renderLayer();
    const frames = new Set<string>();
    await vi.waitFor(
      () => {
        const canvas = shownCanvas();
        if (canvas !== null) frames.add(canvas.toDataURL());
        expect(frames.size).toBeGreaterThanOrEqual(3);
      },
      { timeout: 10_000, interval: 50 },
    );
    // The still tree stays drawn under it, hidden while the frames show.
    const drawn = layerOf()?.querySelector<HTMLElement>(":scope > :has([data-plugin-drawn])");
    expect(drawn?.style.opacity).toBe("0");
  });

  it("draws the Svg still, and plays nothing, when the person asks for reduced motion", async () => {
    using _gpu = nameHardwareGpu();
    using _motion = askReducedMotion();
    await using _screen = await renderLayer();
    const still = layerOf()?.querySelector<HTMLImageElement>("[data-plugin-drawn='Backdrop'] img");
    if (still == null) throw new Error("no still image");
    const source = decodeURIComponent(still.src);
    expect(source).toContain("#808080");
    expect(source).not.toContain("<animate");
    // No moving image mounts, so no canvas can show frames: the still image is the only one.
    expect(layerOf()?.querySelectorAll("img")).toHaveLength(1);
    expect(shownCanvas()).toBeNull();
  });

  it("paints the shader's frosted glass into the panes under the glass parts", async () => {
    localStorage.removeItem("backdrop-shader-rest-until");
    localStorage.removeItem("backdrop-shader-playing-at");
    using _glass = markGlass();
    await using _screen = await render(
      <div data-engine-backdrop="" style={{ position: "relative", width: 320, height: 200 }}>
        <ModShader
          ir={sky.ir}
          values={sky.values}
          svg={{
            source:
              '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 10"><rect width="16" height="10" fill="#203050"/></svg>',
            alt: "Night sky",
          }}
        />
      </div>,
    );
    await vi.waitFor(
      () => {
        const pane = document.querySelector<HTMLCanvasElement>(
          "[data-engine-frost-pane='sidebar'] > canvas",
        );
        expect(pane?.height).toBeGreaterThan(0);
        expect(document.documentElement.hasAttribute("data-engine-frost")).toBe(true);
      },
      { timeout: 10_000, interval: 100 },
    );
  });
});
