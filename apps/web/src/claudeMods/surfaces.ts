/*
 * Ported from Claude Desktop 7.37095.0 (ion-dist.asar c2719cf1b-BsXEVHH6.js: the AbovePrompt
 * band's and the SessionMode chip's props, surface CSS and tree shaping, and the metrics a
 * surface reports). Each entry names what the host sends a mod for one component, so mounting
 * a new component is one `ModSurface` line.
 */
import type { ModUiNode } from "@t3tools/contracts/modUi";

export interface SurfaceMetrics {
  readonly bodyColumns: number;
  readonly bodyRows: number;
  readonly offset: number;
}

export interface SurfaceHostState {
  readonly isWorking: boolean;
}

export interface ModSurfaceKind {
  readonly propsOf: (metrics: SurfaceMetrics, host: SurfaceHostState) => Record<string, unknown>;
  /** Extra CSS inside the surface's shadow root. */
  readonly surfaceCss: string;
  /** Desktop redraws some sites from a reshaped tree (the SessionMode chip is one line). */
  readonly shapeTree?: (tree: ModUiNode) => ModUiNode;
  /** Pixels at the inline end that the mod's columns must leave free. */
  readonly reservedInline?: (root: ShadowRoot) => number;
}

const rem = (value: number) => `calc(${value}rem * var(--cds-rem-scale, 1))`;
/** `var(--cds-x)` to `--cds-x:var(--cds-x--sm)`: the band uses the small step of a token. */
const small = (name: string) => `--cds-${name}:var(--cds-${name}--sm)`;
const BAND_BUTTON = 'button:not([data-press-close]):not([data-engine-select]):not([type="submit"])';
const BAND_CONTROL = [
  `--cds-radius:${rem(0.4375)}`,
  small("h-control"),
  `--cds-h-control-nested:${rem(1.25)}`,
  `--cds-icon:${rem(1)}`,
  `--cds-pad-xs:${rem(0.375)}`,
  `--cds-pad-sm:${rem(0.5)}`,
  `--cds-pad-md:${rem(0.625)}`,
  `--cds-pad-lg:${rem(0.875)}`,
  `--cds-pad-xl:${rem(1.375)}`,
  `--cds-font-size-caption:${rem(0.75)}`,
  `--cds-font-size-body:${rem(0.875)}`,
  small("font-size-prose"),
  `--cds-leading-body:${rem(1.25)}`,
  small("leading-prose"),
].join(";");

const BAND_CSS = [
  ":host{--engine-band-line:var(--cds-leading-body);",
  "--engine-dim-ink:var(--muted-as-secondary, var(--cds-text-muted));",
  "--engine-button-dim-ink:var(--cds-text-secondary)}",
  `${BAND_BUTTON}{${BAND_CONTROL};`,
  "margin-block:calc((var(--engine-band-line) - var(--cds-h-control))/2)}",
  "button[data-press-plain]{height:var(--cds-h-control) !important;",
  "min-height:0 !important;",
  "padding:calc((var(--cds-h-control) - 1lh)/2) var(--cds-pad-md) !important;",
  "border-radius:var(--cds-radius) !important}",
  'button[data-press-key^="host-turn-off:"]{height:auto !important;',
  "white-space:normal;overflow-wrap:anywhere;text-align:start}",
  'button[data-engine-select],button[type="submit"],input[data-held-field]{',
  "height:1lh !important;min-height:0 !important;",
  "padding-block:0 !important;",
  "padding-inline:var(--cds-pad-sm) !important}",
  "textarea[data-held-field]{max-height:12lh !important;",
  "padding-block:0 !important;",
  "padding-inline:var(--cds-pad-sm) !important}",
  'form[data-engine-input="lines"] [data-engine-caption],form[data-engine-input="lines"]>button{',
  "margin-block-start:0 !important}",
].join("");

const pixels = (value: string) => {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
};
/** The band's close button keeps its column: the mod lays its rows out beside it. */
const bandCloseWidth = (root: ShadowRoot) => {
  const close = root.querySelector("button[data-press-close]")?.parentElement;
  if (close === null || close === undefined) return 0;
  const style = getComputedStyle(close);
  const row = close.parentElement;
  return (
    close.getBoundingClientRect().width +
    pixels(style.marginInlineStart) +
    pixels(style.marginInlineEnd) +
    (row === null ? 0 : pixels(getComputedStyle(row).columnGap))
  );
};

/** One line of a mod's tree: Desktop gives it to the SessionMode chip and to agent rows. */
export const SESSION_MODE_CSS = [
  ":host{display:block;min-width:0;max-width:100%;overflow:hidden;",
  "white-space:nowrap;text-overflow:ellipsis;color:inherit;",
  "line-height:inherit;",
  "--engine-dim-ink:var(--muted-as-secondary, var(--cds-text-muted))}",
  ":host :not(style):not(button){display:inline !important;",
  "white-space:nowrap !important;overflow-wrap:normal !important;",
  "font-size:inherit !important;line-height:inherit !important}",
  ":host [data-press-cue]{display:none !important}",
  ":host button{display:inline-flex !important;align-items:center;",
  "white-space:nowrap !important;height:auto !important;",
  "min-height:0 !important;",
  "max-height:1lh;margin:0 .25ch;padding:0 .5ch !important;",
  "font:inherit !important;line-height:1 !important;",
  "vertical-align:baseline;",
  "color:inherit !important;border-radius:4px !important;",
  "background:var(--cds-bg-neutral) !important;",
  "box-shadow:none !important}",
  ":host button[data-press-dim]{color:var(--engine-dim-ink,var(--cds-text-secondary)) !important}",
  ":host button:hover{",
  "background:var(--cds-bg-neutral-hover) !important;",
  "color:var(--cds-text-primary) !important}",
  ":host button:focus-visible{",
  "box-shadow:inset 0 0 0 1px var(--cds-fill-accent) !important}",
].join("");

type Flat = ReadonlyArray<ModUiNode>;
const squash = (text: string) => text.replace(/\s+/g, " ");
const firstLine = (text: string) =>
  squash(
    text
      .split("\n")
      .map((line) => line.replace(/^#+\s*/, "").trim())
      .find((line) => line !== "") ?? "",
  );
const MARKDOWN_LEAD = /^(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+|\[[ xX]\]\s+)+/;
const MARKDOWN_RULE = /^(?:[-*_=]{3,}|`{3,}.*|~{3,}.*)$/;
const plainMarkdown = (text: string) =>
  text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
    .replace(/<((?:https?|mailto):[^>\s]+)>/g, "$1")
    .replace(/<\/?[A-Za-z][^>]*>/g, "")
    .replace(/(`+)([^`]+)\1/g, "$2")
    .replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
    .replace(/\*([^*\s][^*]*)\*/g, "$1")
    .replace(/(^|[^\w])_([^_\s][^_]*)_(?=[^\w]|$)/g, "$1$2")
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, "$1");
const markdownLine = (text: string) => {
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "" || MARKDOWN_RULE.test(line)) continue;
    const plain = plainMarkdown(line.replace(MARKDOWN_LEAD, "")).replace(/\s+/g, " ").trim();
    if (plain !== "") return plain;
  }
  return "";
};
/** A node's words on one line, as the chip shows a tree it cannot lay out. */
const wordsOf = (node: ModUiNode): string => {
  if (typeof node === "string") return node;
  switch (node.type) {
    case "Svg":
    case "Client":
    case "engine":
    case "Input":
    case "Select":
      return "";
    case "Markdown":
      return markdownLine(node.props.text);
    case "Box":
    case "Text":
    case "Link":
    case "fragment": {
      if (node.type === "Link" && (node.children === undefined || node.children.length === 0))
        return node.props.label === undefined ? "" : firstLine(node.props.label);
      const parts = (node.children ?? []).map(wordsOf);
      return node.type === "Text" || node.type === "Link"
        ? parts.join("")
        : parts
            .map((part) => part.trim())
            .filter((part) => part !== "")
            .join("\n");
    }
    case "Button":
      return firstLine(node.props.label);
    case "Code":
      return firstLine(node.props.source);
    case "Progress":
      return firstLine(node.props.label);
    case "Image":
      return "";
  }
};
const lineOf = (node: ModUiNode) => squash(wordsOf(node));
/** Joins non-empty runs with a space between them. */
const spaced = (runs: ReadonlyArray<Flat>): Flat => {
  const joined: Array<ModUiNode> = [];
  for (const run of runs) {
    if (run.length === 0) continue;
    if (joined.length > 0) joined.push(" ");
    joined.push(...run);
  }
  return joined;
};
const buttonsOf = (node: ModUiNode): Flat => {
  if (typeof node === "string") return [];
  if (node.type === "Button") return [node];
  return node.type === "Box" || node.type === "Text"
    ? (node.children ?? []).flatMap(buttonsOf)
    : [];
};
const textOf = (node: ModUiNode): Flat => {
  if (typeof node === "string") {
    const line = lineOf(node);
    return line === "" ? [] : [line];
  }
  if (node.type === "Button") return [];
  if (node.type === "Text")
    return [
      {
        type: "Text",
        ...(node.props === undefined ? {} : { props: node.props }),
        children: (node.children ?? []).flatMap(textOf),
      },
    ];
  if (node.type === "Box") return spaced((node.children ?? []).map(textOf));
  const line = lineOf(node);
  return line === "" ? [] : [line];
};
/** Desktop's chip: the mod's buttons first, then the rest of its tree as one line of text. */
const sessionModeShape = (tree: ModUiNode): ModUiNode => ({
  type: "Box",
  children: spaced([...buttonsOf(tree).map((button) => [button]), textOf(tree)]),
});

/**
 * Desktop's agent row drawing (c95e4d2cf `Ka`): the engine slot becomes the row's words, a
 * Button drops out and a Link draws as plain text, all on the row's one line.
 */
const agentRowWords = (node: ModUiNode, words: string): ModUiNode => {
  if (typeof node === "string") return node;
  if (node.type === "engine") return words;
  if (node.type === "Button") return "";
  if (
    (node.type !== "Box" &&
      node.type !== "Text" &&
      node.type !== "Link" &&
      node.type !== "fragment") ||
    node.children === undefined ||
    node.children.length === 0
  )
    return node;
  const children = node.children.map((child) => agentRowWords(child, words));
  return node.type === "Link" ? { type: "Text", children } : { ...node, children };
};
export const agentRowShape =
  (words: string) =>
  (tree: ModUiNode): ModUiNode => ({ type: "Text", children: [agentRowWords(tree, words)] });
/** Whether the mod's row says anything beyond the engine's words (Desktop's `isDrawn`). */
export const agentRowIsDrawn = (tree: ModUiNode): boolean =>
  wordsOf(agentRowWords(tree, "")).trim() !== "";
const hasWords = (node: ModUiNode): boolean =>
  typeof node === "string"
    ? node.trim() !== ""
    : node.type === "Text" && (node.children ?? []).some(hasWords);
/** Desktop's `Io`: whether a tree draws anything a person sees, so its site shows. */
export const isDrawable = (node: ModUiNode): boolean => {
  if (typeof node === "string") return node.trim() !== "";
  switch (node.type) {
    case "Button":
    case "Input":
    case "Select":
    case "Svg":
    case "Client":
    case "Code":
      return true;
    case "Markdown":
      return node.props.text.trim() !== "";
    case "engine":
      return false;
    case "Link":
      return node.children === undefined || node.children.length === 0
        ? (node.props.label ?? node.props.href).trim() !== ""
        : node.children.some(hasWords);
    case "fragment":
      return (node.children ?? []).some(isDrawable);
    case "Box":
    case "Text": {
      const props = node.props ?? {};
      const isPainted =
        typeof props.backgroundColor === "string" ||
        (node.type === "Box"
          ? typeof props.borderStyle === "string" && props.borderStyle !== ""
          : props.inverse === true);
      return isPainted || (node.children ?? []).some(isDrawable);
    }
    case "Progress":
    case "Image":
      return true;
  }
};

const FLOAT_PROPS = new Set(["position", "top", "bottom", "left", "right", "anchor"]);
/** A float (an absolute Box) drawn in its cell's flow, as Desktop anchors it to the cell. */
const unfloat = (node: ModUiNode): ModUiNode => {
  if (typeof node === "string" || (node.type !== "Box" && node.type !== "Text")) return node;
  const props =
    node.type === "Box" && node.props !== undefined
      ? Object.fromEntries(Object.entries(node.props).filter(([key]) => !FLOAT_PROPS.has(key)))
      : node.props;
  return {
    ...node,
    ...(props === undefined ? {} : { props }),
    ...(node.children === undefined ? {} : { children: node.children.map(unfloat) }),
  };
};
/**
 * Desktop's BesidePrompt cells (c95e4d2cf `Cc`): each Box child of the tree is a cell, laid
 * left to right along the gutter's foot, its floats drawn above it.
 */
const besidePromptShape = (tree: ModUiNode): ModUiNode => ({
  type: "Box",
  props: { flexDirection: "row", alignItems: "flex-end", columnGap: 1, height: "100%" },
  children:
    typeof tree !== "string" && tree.type === "Box"
      ? (tree.children ?? []).flatMap((cell) =>
          typeof cell !== "string" && cell.type === "Box" ? [unfloat(cell)] : [],
        )
      : [],
});

const scrollOf = (metrics: SurfaceMetrics) => ({
  offset: metrics.offset,
  bodyRows: metrics.bodyRows,
});

export const MOD_SURFACES = {
  AbovePrompt: {
    propsOf: (metrics, host) => ({
      hasSurvey: false,
      isWorking: host.isWorking,
      maxRows: 12,
      bodyColumns: metrics.bodyColumns,
      scroll: scrollOf(metrics),
      view: {},
    }),
    surfaceCss: BAND_CSS,
    reservedInline: bandCloseWidth,
  },
  BesidePrompt: {
    propsOf: (metrics, host) => ({
      maxColumns: metrics.bodyColumns,
      floatRows: Math.min(14, metrics.bodyRows),
      floatColumns: metrics.bodyColumns,
      isWorking: host.isWorking,
      view: {},
    }),
    // Only what a mod inks takes the pointer (Desktop's `Zc`).
    surfaceCss:
      ":host{pointer-events:none}*{pointer-events:none}[data-ink],[data-solid],button,a,input,select,textarea{pointer-events:auto}",
    shapeTree: besidePromptShape,
  },
  SessionMode: {
    propsOf: () => ({ modes: [] }),
    surfaceCss: SESSION_MODE_CSS,
    shapeTree: sessionModeShape,
  },
} satisfies Record<string, ModSurfaceKind>;

export type ModSurfaceComponent = keyof typeof MOD_SURFACES;
