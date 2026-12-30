/*
 * Ported from Claude Desktop 7.37095.0 (ion-dist.asar c2719cf1b-BsXEVHH6.js: the AbovePrompt
 * band's and the SessionMode chip's props, surface CSS and tree shaping, and the metrics a
 * surface reports). Each entry names what the host sends a mod for one component, so mounting
 * a new component is one `ModSurface` line.
 */
import type { ModUiNode } from "@t3tools/contracts/modUi";
import {
  besidePromptShape,
  MOD_SURFACE_PROPS,
  sessionModeShape,
  type SurfaceMetrics,
} from "@t3tools/client-runtime/state/mod-ui-tree";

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

export const MOD_SURFACES = {
  AbovePrompt: {
    propsOf: MOD_SURFACE_PROPS.AbovePrompt,
    surfaceCss: BAND_CSS,
    reservedInline: bandCloseWidth,
  },
  BesidePrompt: {
    propsOf: MOD_SURFACE_PROPS.BesidePrompt,
    // Only what a mod inks takes the pointer (Desktop's `Zc`).
    surfaceCss:
      ":host{pointer-events:none}*{pointer-events:none}[data-ink],[data-solid],button,a,input,select,textarea{pointer-events:auto}",
    shapeTree: besidePromptShape,
  },
  SessionMode: {
    propsOf: MOD_SURFACE_PROPS.SessionMode,
    surfaceCss: SESSION_MODE_CSS,
    shapeTree: sessionModeShape,
  },
} satisfies Record<string, ModSurfaceKind>;

export type ModSurfaceComponent = keyof typeof MOD_SURFACES;
