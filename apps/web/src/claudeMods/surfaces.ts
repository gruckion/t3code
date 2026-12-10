/*
 * Ported from Claude Desktop 7.37095.0 (ion-dist.asar c2719cf1b-BsXEVHH6.js: the AbovePrompt
 * band's props and surface CSS, and the metrics a surface reports). Each entry names what the
 * host sends a mod for one component, so mounting a new component is one `ModSurface` line.
 */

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
  ":host{padding-block:calc((40px - 1lh)/2);--engine-band-line:var(--cds-leading-body);",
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
  },
} satisfies Record<string, ModSurfaceKind>;

export type ModSurfaceComponent = keyof typeof MOD_SURFACES;

/** A Pane's props: its roster entry plus the host's metrics. */
export function paneProps(
  pane: { readonly title: string; readonly placement?: string },
  isFocused: boolean,
  metrics: SurfaceMetrics,
): Record<string, unknown> {
  return {
    title: pane.title,
    isFocused,
    bodyColumns: metrics.bodyColumns,
    placement: pane.placement ?? "panel",
    scroll: scrollOf(metrics),
    view: {},
  };
}
