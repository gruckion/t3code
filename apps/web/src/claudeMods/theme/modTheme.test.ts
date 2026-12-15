import { resolveTheme } from "@pierre/diffs";
import { describe, expect, it } from "vite-plus/test";

import { resolveDiffThemeName, setModCodeTheme } from "~/lib/diffRendering";

import { parseStillGround } from "./desktopGround.js";
import { paletteTable, parseModPalette } from "@t3tools/client-runtime/mod-palette";
import { parseThemeSound } from "./desktopSound.js";
import { fontRefusal, loadThemeFonts } from "./desktopThemeFonts.js";
import { parseThemeStyle, styledVariant, themeStyleVariables } from "./desktopThemeStyle.js";
import exLook from "./fixtures/ex-look.answers.json";
import full from "./fixtures/t3-theme-full.answers.json";
import { paletteDocumentCss, paletteShadowCss } from "./modPaletteCss";
import { type ThreadMoment, threadCues, workCounts } from "./threadCues";

// The answers Claude Code 2.1.341 gave a desktop client for `Theme` instances: t3-theme-full
// (corpus/synthetic) and ex-look (conformance/example-mods), from proof/protocol.

describe("a mod theme's palette", () => {
  it("paints ex-look's paper ramps the way Desktop's graph derives them", () => {
    const palette = parseModPalette(exLook.theme.props.colors);
    expect(palette?.id).toBe("mod-palette");
    const table = paletteTable(palette);
    expect(table.light["surface-0"]).toBe("#efe6d3");
    expect(table.dark["surface-0"]).toBe("#1f1a15");
    expect(table.light["fill-accent"]).toBe("#4782b9");
  });

  it("keeps t3-theme-full's message colors and its more-contrast id", () => {
    const palette = parseModPalette(full.theme.props.colors);
    expect(palette?.id).toBe("mod-palette-more-contrast");
    const css = paletteDocumentCss(paletteTable(palette), {
      light: {},
      dark: { "bg-user-message": "#2a2a00", "text-user-message": "#ffff99" },
    });
    const dark = css.slice(css.indexOf("html[data-mod-palette].dark"));
    expect(dark).toContain("--cds-bg-user-message:#2a2a00;");
    expect(dark).toContain("--cds-text-user-message:#ffff99;");
    expect(css).toContain("--app-theme-canvas:var(--cds-surface-0) !important;");
    expect(css).toContain("--app-theme-message-surface:var(--cds-bg-user-message) !important;");
  });

  it("gives mod surfaces the same tokens under :host", () => {
    const css = paletteShadowCss(paletteTable(parseModPalette(exLook.theme.props.colors)), {
      light: {},
      dark: {},
    });
    expect(css).toMatch(/^:host\{.*--cds-surface-0:#efe6d3;/);
    expect(css).toContain(":host-context(.dark){");
  });
});

describe("a mod theme's style", () => {
  it("marks the rules t3-theme-full's style sets and drops the text under 3:1", () => {
    const style = parseThemeStyle(full.style.props.style);
    if (typeof style === "string") throw new Error(style);
    const palette = paletteTable(parseModPalette(full.theme.props.colors));
    const result = themeStyleVariables(style, {
      messageColors: {},
      literalOf: (token) => palette.dark[token] ?? "",
      fontNames: new Map(),
      keepsOwnFont: false,
      isForOtherMode: false,
      isOverBackdrop: true,
    });
    expect(result.marks.split(" ")).toEqual(
      expect.arrayContaining(["user-2", "user-box", "reply-1", "reply-box", "tool-1", "tool-box"]),
    );
    expect(result.isTilted).toBe(true);
    expect(result.variables.size).toBeGreaterThan(0);
  });

  it("picks a message's rule from its id as Desktop's nb does", () => {
    expect(styledVariant({ component: "UserMessage", requestId: "abc" })).toBe("user 2:1 3:1 4:3");
    expect(styledVariant({ component: "AssistantMessage", requestId: "abc" })).toMatch(/^reply /);
  });
});

describe("a mod theme's sound and ground", () => {
  it("reads t3-theme-full's seven cues and its ambience", () => {
    const sound = parseThemeSound(full.sound.props.sound);
    if (typeof sound === "string") throw new Error(sound);
    expect(Object.keys(sound.cues).toSorted()).toEqual(
      ["ask", "click", "compact", "done", "error", "send", "tool"].toSorted(),
    );
    expect(sound.ambience).not.toBeNull();
  });

  it("refuses a sound with neither ambience nor cue", () => {
    expect(parseThemeSound({})).toBe("sound needs an ambience or at least one cue");
  });

  it("reads still grounds and refuses a backdrop that holds a scene", () => {
    expect(parseStillGround({ color: "surface-1" })).toEqual({
      style: { backgroundColor: "var(--cds-surface-1)" },
    });
    expect(parseStillGround({ scene: "t3-grid", color: "#000000" })).toBeNull();
  });
});

describe("a mod palette's code theme", () => {
  it("keeps the names Desktop offers and drops the rest, as Desktop's ve does", () => {
    expect(parseModPalette(full.theme.props.colors)?.codeTheme).toEqual({ dark: "monokai" });
  });

  it("puts the palette's code theme over T3's once it loads, and keeps T3's for one it lacks", async () => {
    setModCodeTheme({ light: "claude-light", dark: "monokai" });
    try {
      expect(resolveDiffThemeName("dark")).toBe("pierre-dark");
      await resolveTheme("monokai", "highlights");
      expect(resolveDiffThemeName("dark")).toBe("monokai");
      expect(resolveDiffThemeName("light")).toBe("t3-light");
      await expect(resolveTheme("claude-light", "highlights")).rejects.toThrow();
      expect(resolveDiffThemeName("light")).toBe("t3-light");
    } finally {
      setModCodeTheme(undefined);
    }
    expect(resolveDiffThemeName("dark")).toBe("pierre-dark");
  });
});

describe("a mod theme's fonts", () => {
  // The smallest font Desktop's check takes: a TrueType header with no tables.
  const EMPTY_TTF = Uint8Array.from([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const ID = "a".repeat(64);

  it("fetches a font in chunks under a private name, as Desktop's pt does", async () => {
    const asked: Array<string> = [];
    const fonts = await loadThemeFonts(
      async (request) => {
        asked.push(request.requestId);
        return { props: { bytes: 12, of: 1, data: btoa(String.fromCharCode(...EMPTY_TTF)) } };
      },
      [{ family: "Quill", weight: 700, italic: true, id: ID }],
      () => false,
    );
    expect(asked).toEqual([`font:${ID}:0`]);
    expect(fonts).toHaveLength(1);
    expect(fonts[0]).toMatchObject({ family: "Quill", weight: "700", isItalic: true });
    expect(fonts[0]?.privateName).toMatch(/^mod-font-/);
  });

  it("refuses a font collection and drops a font without a hash id", async () => {
    expect(fontRefusal(new TextEncoder().encode("ttcf00000000"))).toMatch(/not a collection/);
    const fonts = await loadThemeFonts(
      async () => undefined,
      [{ family: "Quill", id: "short" }],
      () => false,
    );
    expect(fonts).toEqual([]);
  });

  it("names a loaded font first and the generic family's Desktop token after it", () => {
    const style = parseThemeStyle({ Text: { fontFamily: ["Quill", "serif"] } });
    if (typeof style === "string") throw new Error(style);
    const result = themeStyleVariables(style, {
      messageColors: {},
      literalOf: () => "",
      fontNames: new Map([["Quill", "mod-font-1"]]),
      keepsOwnFont: false,
      isForOtherMode: false,
      isOverBackdrop: false,
    });
    expect([...result.variables.values()]).toContain('"mod-font-1", var(--cds-font-voice)');
    expect(result.marks.split(" ")).toContain("fonts");
  });
});

describe("a mod theme's cues", () => {
  const moment: ThreadMoment = {
    runId: "run-1",
    status: "running",
    toolCount: 2,
    compactCount: 0,
    isAsking: false,
  };

  it("plays compact when a compaction finishes, and not tool for it", () => {
    const running = { item: { type: "compaction", status: "running" } };
    const done = { item: { type: "compaction", status: "completed" } };
    expect(workCounts([running])).toEqual({ toolCount: 0, compactCount: 0 });
    expect(workCounts([done])).toEqual({ toolCount: 0, compactCount: 1 });
    expect(threadCues(moment, { ...moment, compactCount: 1 })).toEqual(["compact"]);
  });

  it("plays tool before compact, in Desktop's order, and nothing while a prompt asks", () => {
    expect(threadCues(moment, { ...moment, toolCount: 3, compactCount: 1 })).toEqual([
      "tool",
      "compact",
    ]);
    expect(threadCues(moment, { ...moment, compactCount: 1, isAsking: true })).toEqual(["ask"]);
  });
});
