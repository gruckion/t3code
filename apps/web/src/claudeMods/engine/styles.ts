/*
 * Ported from Claude Desktop 7.37095.0 (ion-dist.asar c2719cf1b-BsXEVHH6.js, the engine
 * renderer's style rules). How a mod's Box and Text props become CSS: widths count in `ch`,
 * heights in rows of `--engine-row-unit`, size words map to Desktop's --cds-* tokens, and
 * colours resolve through Claude Code's theme keys and ANSI names.
 */
import type { ModUiStyleProps } from "@t3tools/contracts";

type Props = ModUiStyleProps;
type Scalar = Props[string];
export type ColorOf = (name: string) => string;

const cds = (name: string) => `var(--cds-${name})`;
const SUBTLE = "var(--muted-as-secondary, var(--cds-text-muted))";

const RGB_FUNCTION = /^(?:rgb|rgba|hsl|hsla)\([\d\s.,%/]+\)$/i;
const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const ANSI: Readonly<Record<string, string>> = {
  black: "#000000",
  red: "#e5484d",
  green: "#46a758",
  yellow: "#f5d90a",
  blue: "#3e63dd",
  magenta: "#d6409f",
  cyan: "#05a2c2",
  white: "#ffffff",
  gray: "#8b8d98",
  grey: "#8b8d98",
  blackBright: "#6e6e6e",
  redBright: "#ff6369",
  greenBright: "#5bd07f",
  yellowBright: "#ffe629",
  blueBright: "#5b8def",
  magentaBright: "#ee6ac2",
  cyanBright: "#3ec2e0",
  whiteBright: "#ffffff",
};
const FIXED: Readonly<Record<string, string>> = {
  bashBorder: "#ff0087",
  red_FOR_SUBAGENTS_ONLY: "#dc2626",
  blue_FOR_SUBAGENTS_ONLY: "#6a9bcc",
  green_FOR_SUBAGENTS_ONLY: "#16a34a",
  yellow_FOR_SUBAGENTS_ONLY: "#ca8a04",
  purple_FOR_SUBAGENTS_ONLY: "#827dbd",
  pink_FOR_SUBAGENTS_ONLY: "#c46686",
  cyan_FOR_SUBAGENTS_ONLY: "#0891b2",
  professionalBlue: "#6a9bcc",
  chromeYellow: "#fbbc04",
  fastMode: "#ff6a00",
  fastModeShimmer: "#ff9632",
  rainbow_red: "#eb5f57",
  rainbow_orange: "#f58b57",
  rainbow_yellow: "#fac35f",
  rainbow_green: "#91c882",
  rainbow_blue: "#82aadc",
  rainbow_indigo: "#9b82c8",
  rainbow_violet: "#c882b4",
  rainbow_red_shimmer: "#fa9b93",
  rainbow_orange_shimmer: "#ffb989",
  rainbow_yellow_shimmer: "#ffe19b",
  rainbow_green_shimmer: "#b9e6b4",
  rainbow_blue_shimmer: "#b4cdf0",
  rainbow_indigo_shimmer: "#c3b4e6",
  rainbow_violet_shimmer: "#e6b4d2",
};
const THEME_KEYS: Readonly<Record<string, string>> = {
  text: cds("text-primary"),
  inverseText: cds("on-primary"),
  inactive: cds("text-secondary"),
  inactiveShimmer: SUBTLE,
  subtle: SUBTLE,
  background: cds("bg-accent"),
  promptBorder: cds("border-strong"),
  promptBorderShimmer: cds("border"),
  error: cds("text-danger"),
  success: cds("text-success"),
  warning: cds("text-warning"),
  warningShimmer: cds("text-warning"),
  claude: cds("fill-brand"),
  claudeShimmer: cds("fill-brand-hover"),
  clawd_body: cds("fill-brand"),
  briefLabelClaude: cds("fill-brand"),
  orange_FOR_SUBAGENTS_ONLY: cds("fill-brand"),
  permission: cds("text-accent"),
  permissionShimmer: cds("fill-accent-hover"),
  suggestion: cds("text-accent"),
  remember: cds("text-accent"),
  ide: cds("text-accent"),
  rate_limit_fill: cds("fill-accent"),
  rate_limit_empty: cds("bg-accent"),
  briefLabelYou: cds("text-accent"),
  claudeBlue_FOR_SYSTEM_SPINNER: cds("text-accent"),
  claudeBlueShimmer_FOR_SYSTEM_SPINNER: cds("fill-accent-hover"),
  autoAccept: cds("text-pro"),
  autoAcceptShimmer: cds("fill-pro-hover"),
  skill: cds("text-pro"),
  merged: cds("text-git-merged"),
  effortUltra: cds("text-pro"),
  planMode: cds("text-success"),
  diffAdded: cds("text-git-added"),
  diffRemoved: cds("text-git-removed"),
  diffAddedDimmed: cds("bg-git-added"),
  diffRemovedDimmed: cds("bg-git-removed"),
  diffAddedWord: cds("fill-git-added"),
  diffRemovedWord: cds("fill-git-removed"),
  userMessageBackground: cds("surface-1"),
  userMessageBackgroundHover: cds("surface-2"),
  composerSidebarBackground: cds("surface-panel"),
  bashMessageBackgroundColor: cds("surface-1"),
  memoryBackgroundColor: cds("surface-1"),
  clawd_background: cds("surface-0"),
  selectionBg: cds("bg-accent-muted"),
};

const own = (table: Readonly<Record<string, string>>, key: string) =>
  Object.hasOwn(table, key) ? table[key] : undefined;

/** A mod colour as CSS: a theme key, a fixed name, an ANSI name, hex or rgb()/hsl(). */
export const colorOf: ColorOf = (name) =>
  own(THEME_KEYS, name) ??
  own(FIXED, name) ??
  own(ANSI, name.replace(/^ansi:/, "")) ??
  (HEX.test(name) || RGB_FUNCTION.test(name) ? name : "currentColor");

const TEXT_PRIMARY = cds("text-primary");
const SURFACE_0 = cds("surface-0");
const DIM_INK = `var(--engine-dim-ink,${cds("text-secondary")})`;
const dimMix = (color: string) => `color-mix(in srgb,${color} 60%,transparent)`;

const decl = (name: string, value: string | number | undefined) =>
  value === undefined ? undefined : `${name}:${value}`;
const defined = <T>(value: T | undefined): value is T => value !== undefined;

function pick(props: Props, key: string, allowed: ReadonlySet<string>): string | undefined {
  const value = props[key];
  return typeof value === "string" && allowed.has(value) ? value : undefined;
}
function stringColor(props: Props, key: string, color: ColorOf): string | undefined {
  const value = props[key];
  return typeof value === "string" ? color(value) : undefined;
}
function setColor(props: Props, key: string, color: ColorOf): string | undefined {
  const value = stringColor(props, key, color);
  return value === "currentColor" ? undefined : value;
}
function finite(props: Props, key: string): number | undefined {
  const value = props[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
const PERCENT = /^\d+(?:\.\d+)?%$/;
export function sized(props: Props, key: string, unit: "ch" | "lh"): string | undefined {
  const value: Scalar | undefined = props[key];
  if (typeof value === "number" && Number.isFinite(value)) return `${value}${unit}`;
  return typeof value === "string" && PERCENT.test(value) ? value : undefined;
}
const rows = (count: number | undefined) =>
  count === undefined ? undefined : `calc(${count} * var(--engine-row-unit,.5lh))`;
const cols = (count: number | undefined) => (count === undefined ? undefined : `${count}ch`);

const SIZE_WORDS = new Set(["xs", "sm", "md", "lg", "xl"]);
const MONO_CELLS: Readonly<Record<"across" | "down", Readonly<Record<string, number>>>> = {
  across: { xs: 1, sm: 1, md: 2, lg: 3, xl: 4 },
  down: { xs: 0, sm: 0, md: 1, lg: 1, xl: 2 },
};
function spacing(
  props: Props,
  key: string,
  axis: "across" | "down",
  token: "gap" | "pad",
): string | undefined {
  const word = pick(props, key, SIZE_WORDS);
  if (word !== undefined && props.mono !== true) return cds(`${token}-${word}`);
  const count = word === undefined ? finite(props, key) : MONO_CELLS[axis][word];
  return axis === "across" ? cols(count) : rows(count);
}

const ALIGN = new Set(["flex-start", "center", "flex-end", "stretch", "auto"]);
const DIRECTION = new Set(["row", "column", "row-reverse", "column-reverse"]);
const WRAP = new Set(["nowrap", "wrap", "wrap-reverse"]);
const JUSTIFY = new Set([
  "flex-start",
  "center",
  "flex-end",
  "space-between",
  "space-around",
  "space-evenly",
]);
const OVERFLOW = new Set(["visible", "hidden"]);
const SAFE = new Set(["center", "flex-end"]);

export const MONO_GRID = [
  `--engine-mono-cell:${cds("font-mono")}`,
  `--engine-title-face:${cds("font-mono")}`,
  "--engine-row-unit:1lh",
  `font-family:${cds("font-mono")}`,
  `font-size:${cds("font-size-code")}`,
  "font-variant-ligatures:none",
  "line-height:round(1.2em,1px)",
  "letter-spacing:normal",
  "white-space-collapse:preserve",
  "direction:ltr",
];

export const isAbsolute = (props: Props) => props.position === "absolute";
const clampOffset = (props: Props, key: string) => {
  const value = finite(props, key);
  return value === undefined
    ? undefined
    : Number(Math.max(-10_000, Math.min(10_000, value)).toFixed(3));
};
export function offsets(props: Props): ReadonlyArray<string | undefined> {
  const at = (key: string, unit: string) => {
    const value = clampOffset(props, key);
    return value === undefined ? undefined : `${value}${unit}`;
  };
  return [
    decl("top", at("top", "lh")),
    decl("bottom", at("bottom", "lh")),
    decl("left", at("left", "ch")),
    decl("right", at("right", "ch")),
  ];
}

const BORDER_SHAPES: Readonly<Record<string, string>> = {
  round: `border-radius:calc(${cds("radius")} + .25rem)`,
  bold: `border-width:2px;border-radius:${cds("radius")}`,
  double: `border-style:double;border-width:3px;border-radius:${cds("radius")}`,
};
export function border(props: Props, color: ColorOf): ReadonlyArray<string | undefined> {
  const style = props.borderStyle;
  if (typeof style !== "string" || style === "") return [];
  const tint = stringColor(props, "borderColor", color);
  return [
    `border:1px solid ${cds("border")}`,
    own(BORDER_SHAPES, style) ?? `border-radius:${cds("radius")}`,
    decl("border-color", props.borderDimColor === true ? dimMix(tint ?? cds("border")) : tint),
  ];
}

function edges(props: Props, kind: "margin" | "padding"): ReadonlyArray<string | undefined> {
  const token = kind === "margin" ? "gap" : "pad";
  const at = (side: string, axis: "across" | "down") =>
    spacing(props, `${kind}${side}`, axis, token);
  const all = at("", "down");
  return [
    all === undefined ? undefined : `${kind}:${all} ${at("", "across") ?? ""}`,
    decl(`${kind}-top`, at("Top", "down") ?? at("Y", "down")),
    decl(`${kind}-bottom`, at("Bottom", "down") ?? at("Y", "down")),
    decl(`${kind}-left`, at("Left", "across") ?? at("X", "across")),
    decl(`${kind}-right`, at("Right", "across") ?? at("X", "across")),
  ];
}

export type Sideways = "full-width" | "sized" | undefined;

function sidewaysRules(props: Props, sideways: Sideways): ReadonlyArray<string> {
  const justify = props.justifyContent;
  const align = props.alignItems;
  if (sideways === undefined) {
    return props.overflowX === "scroll"
      ? [
          "overflow-x:auto",
          "overflow-y:hidden",
          "max-width:100%",
          "white-space:pre",
          ...(typeof justify === "string" && SAFE.has(justify)
            ? [`justify-content:safe ${justify}`]
            : []),
          ...(typeof align === "string" && SAFE.has(align) ? [`align-items:safe ${align}`] : []),
        ]
      : [];
  }
  if (sideways !== "full-width") return [];
  const self = props.alignSelf;
  const safeSelf = typeof self === "string" && SAFE.has(self) ? [`align-self:safe ${self}`] : [];
  if (props.width !== undefined) return ["flex-shrink:0", "white-space:pre-wrap", ...safeSelf];
  return props.minWidth === undefined ? ["min-width:max-content", ...safeSelf] : safeSelf;
}

function blur(props: Props): string | undefined {
  const amount = Number((finite(props, "blur") ?? 0).toFixed(3));
  return amount > 0 && amount <= 4 ? `filter:var(--engine-blur-off,blur(${amount}ch))` : undefined;
}

export function boxStyle(
  props: Props,
  color: ColorOf,
  anchors: boolean,
  sideways: Sideways,
  isOnCellsAlready: boolean,
): string {
  const gapDown = spacing(props, "gap", "down", "gap");
  const position = isAbsolute(props)
    ? ["position:absolute", ...offsets(props)]
    : anchors
      ? ["position:relative"]
      : [];
  return [
    "display:flex",
    "box-sizing:border-box",
    ...(props.mono === true && !isOnCellsAlready ? MONO_GRID : []),
    `flex-direction:${pick(props, "flexDirection", DIRECTION) ?? "row"}`,
    ...position,
    decl("flex-grow", finite(props, "flexGrow")),
    decl("flex-shrink", finite(props, "flexShrink")),
    decl("flex-wrap", pick(props, "flexWrap", WRAP)),
    decl("align-items", pick(props, "alignItems", ALIGN)),
    decl("align-self", pick(props, "alignSelf", ALIGN)),
    decl("justify-content", pick(props, "justifyContent", JUSTIFY)),
    gapDown === undefined
      ? undefined
      : `gap:${gapDown} ${spacing(props, "gap", "across", "gap") ?? ""}`,
    decl("column-gap", spacing(props, "columnGap", "across", "gap")),
    decl("row-gap", spacing(props, "rowGap", "down", "gap")),
    decl("width", sized(props, "width", "ch")),
    decl("height", sized(props, "height", "lh")),
    decl("min-width", sized(props, "minWidth", "ch")),
    decl("min-height", sized(props, "minHeight", "lh")),
    ...edges(props, "margin"),
    typeof props.borderStyle === "string" && props.borderStyle !== ""
      ? `padding:${cds("pad-md")} ${cds("pad-lg")}`
      : undefined,
    ...edges(props, "padding"),
    ...border(props, color),
    decl("background-color", setColor(props, "backgroundColor", color)),
    decl("overflow", pick(props, "overflow", OVERFLOW)),
    ...sidewaysRules(props, sideways),
    blur(props),
    props.display === "none" ? "display:none" : undefined,
  ]
    .filter(defined)
    .join(";");
}

const WEIGHTS = new Set(["regular", "medium", "semibold", "bold"]);
const SIZES = new Set(["caption", "footnote", "body", "heading", "title"]);
export function weightDecls(weight: string): ReadonlyArray<string> {
  return [
    `font-weight:${cds(`font-weight-${weight}`)}`,
    `font-variation-settings:var(--font-opsz-axis,) var(--cds-font-axis-wght-${weight},) "GRAD" var(--cds-font-grad, 0)`,
  ];
}
export function weightOf(props: Props): string | undefined {
  return pick(props, "weight", WEIGHTS) ?? (props.bold === true ? "semibold" : undefined);
}
function sizeDecls(size: string): ReadonlyArray<string> {
  const base = [`font-size:${cds(`font-size-${size}`)}`, `line-height:${cds(`leading-${size}`)}`];
  return size === "title"
    ? [...base, `font-family:var(--engine-title-face,${cds("font-sans-display")})`]
    : base;
}
function typeDecls(props: Props): ReadonlyArray<string> {
  const size = pick(props, "size", SIZES);
  const weight = weightOf(props);
  const cell = `var(--engine-mono-cell,${cds("font-mono-ui")})`;
  return [
    ...(size === undefined ? [] : sizeDecls(size)),
    ...(weight === undefined ? [] : weightDecls(weight)),
    ...(props.mono === true ? [`font-family:${cell}`, `--engine-title-face:${cell}`] : []),
    ...(props.tabular === true ? ["font-variant-numeric:tabular-nums"] : []),
  ];
}

export function inkOf(props: Props, color: ColorOf): string | undefined {
  if (props.dimColor !== true) return stringColor(props, "color", color);
  const tint = setColor(props, "color", color);
  return tint === undefined ? DIM_INK : dimMix(tint);
}
export function decoration(props: Props): string | undefined {
  const lines = [
    props.underline === true ? "underline" : "",
    props.strikethrough === true ? "line-through" : "",
  ].filter((line) => line !== "");
  return lines.length > 0 ? lines.join(" ") : undefined;
}

const ONE_LINE = [
  "display:inline-block",
  "max-width:100%",
  "white-space:pre",
  "overflow:hidden",
  "text-overflow:ellipsis",
  "min-width:0",
];
const ONE_LINE_CLIPPED = ONE_LINE.filter((rule) => rule !== "text-overflow:ellipsis");
const WRAPPED = ["white-space:pre-wrap", "overflow-wrap:anywhere"];
const FULL_WIDTH_TEXT = ["white-space:pre", "min-width:max-content"];

export function textStyle(
  props: Props,
  color: ColorOf,
  isInText: boolean,
  isFullWidth: boolean,
  ignoreDim: boolean,
): string {
  const tint = setColor(props, "color", color);
  const background = setColor(props, "backgroundColor", color);
  const dimInk = tint === undefined || ignoreDim ? undefined : dimMix(tint);
  const isWrapped = props.wrap === undefined || props.wrap === "wrap";
  const maxLines = props.maxLines;
  const clamp =
    typeof maxLines === "number" && Number.isInteger(maxLines)
      ? [
          "display:-webkit-box",
          "-webkit-box-orient:vertical",
          `-webkit-line-clamp:${maxLines}`,
          "overflow:hidden",
        ]
      : [];
  const flow = isFullWidth
    ? FULL_WIDTH_TEXT
    : isWrapped
      ? [...WRAPPED, ...clamp]
      : props.wrap === "clip"
        ? ONE_LINE_CLIPPED
        : ONE_LINE;
  return [
    ...(props.inverse === true
      ? [
          `color:${background ?? SURFACE_0}`,
          `background-color:${tint ?? TEXT_PRIMARY}`,
          props.dimColor === true ? "opacity:.6" : undefined,
        ]
      : [
          decl("color", inkOf(props, color)),
          decl("--engine-dim-ink", dimInk),
          decl("--engine-button-dim-ink", dimInk),
          decl("background-color", background),
        ]),
    ...typeDecls(props),
    props.italic === true ? "font-style:italic" : undefined,
    decl("text-decoration", decoration(props)),
    ...(isInText ? [] : flow),
  ]
    .filter(defined)
    .join(";");
}

const tristate = (value: Scalar | undefined, whenTrue: string, whenFalse: string) =>
  value === true ? whenTrue : value === false ? whenFalse : undefined;
function hoverWeight(bold: Scalar | undefined, weight: string | undefined): string | undefined {
  const isHeavy = weight === "semibold" || weight === "bold";
  if (bold === true) return isHeavy ? weight : "semibold";
  if (bold === false) return isHeavy || weight === undefined ? "regular" : weight;
  return undefined;
}

/** What a Text or Button's `hover` props change while the pointer is over it. */
export function textHoverDecls(props: Props, hover: Props, color: ColorOf): ReadonlyArray<string> {
  const tint = setColor(hover, "color", color);
  const background = setColor(hover, "backgroundColor", color);
  const recolors = hover.color !== undefined || typeof hover.dimColor === "boolean";
  const keepsInverse =
    props.inverse === true &&
    hover.inverse === undefined &&
    hover.color === undefined &&
    typeof hover.dimColor === "boolean";
  const weight = hoverWeight(hover.bold, weightOf(props));
  const clearsLines = hover.underline === false || hover.strikethrough === false;
  return [
    ...(hover.inverse === true
      ? [
          `color:${background ?? SURFACE_0}`,
          `background-color:${tint ?? TEXT_PRIMARY}`,
          tristate(hover.dimColor, "opacity:.6", "opacity:1"),
        ]
      : keepsInverse
        ? [
            tristate(hover.dimColor, "opacity:.6", "opacity:1"),
            decl("background-color", background),
          ]
        : [
            recolors ? `color:${inkOf({ ...props, ...hover }, color) ?? "inherit"}` : undefined,
            decl("background-color", background),
          ]),
    ...(weight === undefined ? [] : weightDecls(weight)),
    tristate(hover.italic, "font-style:italic", "font-style:normal"),
    decl("text-decoration", decoration(hover) ?? (clearsLines ? "none" : undefined)),
  ].filter(defined);
}

/** What a Box's `hover` props change while the pointer is over its keyed ancestor. */
export function boxHoverDecls(props: Props, hover: Props, color: ColorOf): ReadonlyArray<string> {
  const reBorders =
    typeof props.borderStyle === "string" &&
    props.borderStyle !== "" &&
    (hover.borderStyle !== undefined ||
      hover.borderColor !== undefined ||
      hover.borderDimColor !== undefined);
  return [
    ...(reBorders ? border({ ...props, ...hover }, color) : []),
    decl("background-color", setColor(hover, "backgroundColor", color)),
    hover.display === "flex" ? "display:flex" : undefined,
    ...(isAbsolute(props) ? offsets(hover) : []),
  ].filter(defined);
}

/** A row Box: its inline children centre on the row's line. */
export function isRow(props: Props): boolean {
  const direction = pick(props, "flexDirection", DIRECTION);
  return (
    (direction === undefined || direction.startsWith("row")) &&
    pick(props, "alignItems", ALIGN) === undefined
  );
}
export function flowOf(props: Props, sideways: Sideways): Sideways {
  if (sideways === undefined) return props.overflowX === "scroll" ? "full-width" : undefined;
  return props.width === undefined ? sideways : "sized";
}
export function stretchesWide(props: Props, parent: Props | undefined): boolean {
  const width = sized(props, "width", "ch");
  if (width !== undefined || parent === undefined) {
    return width?.endsWith("ch") === true ? !width.startsWith("-") : parent !== undefined;
  }
  const direction = parent.flexDirection;
  const wraps = parent.flexWrap ?? "nowrap";
  const align = (props.alignSelf ?? "auto") === "auto" ? parent.alignItems : props.alignSelf;
  return (
    (direction === "column" || direction === "column-reverse") &&
    (align ?? "stretch") === "stretch" &&
    wraps === "nowrap" &&
    !isAbsolute(props)
  );
}
export function stretchesTall(props: Props, parent: Props | undefined): boolean {
  const height = sized(props, "height", "lh");
  if (height !== undefined || parent === undefined) {
    return height?.endsWith("lh") === true ? !height.startsWith("-") : parent !== undefined;
  }
  const direction = parent.flexDirection ?? "row";
  const wraps = parent.flexWrap ?? "nowrap";
  const align = (props.alignSelf ?? "auto") === "auto" ? parent.alignItems : props.alignSelf;
  return (
    (direction === "row" || direction === "row-reverse") &&
    (align ?? "stretch") === "stretch" &&
    wraps === "nowrap" &&
    !isAbsolute(props)
  );
}

export function svgSize(value: number | undefined): string | undefined {
  return value !== undefined && Number.isFinite(value) && value > 0
    ? `${Math.min(value, 4_096)}px`
    : undefined;
}
