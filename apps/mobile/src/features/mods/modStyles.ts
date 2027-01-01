/*
 * apps/web/src/claudeMods/engine/styles.ts for React Native. Widths count in body-font cells,
 * heights in half-line rows, size words map to Desktop's spacing steps.
 */
import type { ModUiStyleProps } from "@t3tools/contracts/modUi";
import type { DimensionValue, TextStyle, ViewStyle } from "react-native";

import type { MobileFontFamilies } from "../../lib/fontFamilies";
import type { MobileThemeVariables } from "../../lib/mobileTheme";

type Props = ModUiStyleProps;

/** Desktop's type steps (`--cds-font-size-*` over `--cds-leading-*`), in points. */
export const MOD_TYPE = {
  caption: { fontSize: 12, lineHeight: 17 },
  footnote: { fontSize: 13, lineHeight: 17 },
  body: { fontSize: 14, lineHeight: 20 },
  heading: { fontSize: 15, lineHeight: 20 },
  title: { fontSize: 22, lineHeight: 28 },
  code: { fontSize: 13, lineHeight: 19 },
} as const;

/**
 * One column of the body font; the mod lays out in these. Web's cell is 7.7px for its 13px text;
 * DM Sans at 14px runs wider (most on Android), so a box sized in cells for a label still fits it.
 */
export const MOD_CELL = 9.2;
/** One column of the mono grid. */
export const MOD_MONO_CELL = 7.8;
/** `--engine-row-unit`: half a body line. */
export const MOD_ROW = MOD_TYPE.body.lineHeight / 2;
/** A full body line, the unit of a Box `height`. */
export const MOD_LINE = MOD_TYPE.body.lineHeight;

const PAD = { xs: 6, sm: 8, md: 12, lg: 16, xl: 24 } as const;
const GAP = { xs: 8, sm: 12, md: 16, lg: 28, xl: 40 } as const;
export const MOD_RADIUS = 8;
export const MOD_CONTROL_HEIGHT = 32;

/** Desktop's colour tokens a drawing reads, for the app's palette in one appearance. */
export interface ModTokens {
  readonly isDark: boolean;
  readonly textPrimary: string;
  readonly textSecondary: string;
  readonly textMuted: string;
  readonly textAccent: string;
  readonly textDanger: string;
  readonly textSuccess: string;
  readonly textWarning: string;
  readonly textPro: string;
  readonly gitAdded: string;
  readonly gitRemoved: string;
  readonly gitMerged: string;
  readonly onPrimary: string;
  readonly fillAccent: string;
  readonly fillAccentHover: string;
  readonly fillBrand: string;
  readonly fillBrandHover: string;
  readonly fillPrimary: string;
  readonly fillSecondary: string;
  readonly fillSecondaryPressed: string;
  readonly fillSecondaryRing: string;
  readonly fillField: string;
  readonly fillFieldRing: string;
  readonly fillGhostPressed: string;
  readonly bgAccent: string;
  readonly bgNeutral: string;
  readonly bgGitAdded: string;
  readonly bgGitRemoved: string;
  readonly surface0: string;
  readonly surface1: string;
  readonly surfacePopover: string;
  readonly border: string;
  readonly borderStrong: string;
  readonly codeBackground: string;
  readonly fonts: MobileFontFamilies;
  readonly mono: string;
}

/**
 * Desktop's tokens over the app's palette: text and surfaces follow the app's theme so a mod
 * looks at home; the accent, state and git colours keep Desktop's values for each appearance.
 */
export function modTokensOf(
  theme: MobileThemeVariables,
  isDark: boolean,
  fonts: MobileFontFamilies,
  mono: string,
): ModTokens {
  return {
    isDark,
    textPrimary: theme["--color-foreground"],
    textSecondary: theme["--color-foreground-secondary"],
    textMuted: theme["--color-foreground-tertiary"],
    textAccent: isDark ? "#6aabf1" : "#1757ac",
    textDanger: isDark ? "#fa8080" : "#a42528",
    textSuccess: isDark ? "#53c556" : "#006c10",
    textWarning: isDark ? "#e49c06" : "#895902",
    textPro: isDark ? "#a89af0" : "#5437b8",
    gitAdded: isDark ? "#32d74b" : "#1e9e3c",
    gitRemoved: isDark ? "#ff2c56" : "#cd2054",
    gitMerged: isDark ? "#b796ff" : "#8e6bd9",
    onPrimary: theme["--color-prominent-action-foreground"],
    fillAccent: "#257de0",
    fillAccentHover: "#2370cd",
    fillBrand: "#ba5b3c",
    fillBrandHover: "#d97757",
    fillPrimary: theme["--color-prominent-action"],
    fillSecondary: isDark ? "rgba(255, 255, 255, 0.12)" : "rgba(0, 0, 0, 0.05)",
    fillSecondaryPressed: isDark ? "rgba(255, 255, 255, 0.2)" : "rgba(0, 0, 0, 0.1)",
    fillSecondaryRing: isDark ? "rgba(255, 255, 255, 0.06)" : "rgba(11, 11, 11, 0.1)",
    fillField: isDark ? "rgba(255, 255, 255, 0.05)" : "rgba(255, 255, 255, 0.5)",
    fillFieldRing: isDark ? "rgba(255, 255, 255, 0.12)" : "rgba(0, 0, 0, 0.1)",
    fillGhostPressed: isDark ? "rgba(255, 255, 255, 0.1)" : "rgba(0, 0, 0, 0.07)",
    bgAccent: "rgba(37, 125, 224, 0.12)",
    bgNeutral: isDark ? "rgba(255, 255, 255, 0.05)" : "rgba(11, 11, 11, 0.05)",
    bgGitAdded: mixAlpha(isDark ? "#32d74b" : "#1e9e3c", 0.2),
    bgGitRemoved: mixAlpha(isDark ? "#ff2c56" : "#cd2054", 0.2),
    surface0: theme["--color-screen"],
    surface1: theme["--color-card"],
    surfacePopover: theme["--color-sheet-solid"],
    border: theme["--color-border"],
    borderStrong: isDark ? "rgba(255, 255, 255, 0.2)" : "rgba(11, 11, 11, 0.2)",
    codeBackground: theme["--color-md-code-bg"],
    fonts,
    mono,
  };
}

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB = /^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)(?:[\s,/]+([\d.]+%?))?\s*\)$/i;
const HSL =
  /^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%(?:[\s,/]+([\d.]+%?))?\s*\)$/i;

const channel = (value: string) =>
  value.endsWith("%") ? (Number.parseFloat(value) / 100) * 255 : Number.parseFloat(value);
const fraction = (value: string | undefined) =>
  value === undefined
    ? 1
    : value.endsWith("%")
      ? Number.parseFloat(value) / 100
      : Number.parseFloat(value);

/** A CSS colour as red, green, blue (0–255) and alpha (0–1), or null when it is not one. */
function rgbaOf(color: string): readonly [number, number, number, number] | null {
  if (HEX.test(color)) {
    const hex = color.slice(1);
    const full =
      hex.length <= 4
        ? hex
            .split("")
            .map((digit) => digit + digit)
            .join("")
        : hex;
    const at = (index: number) => Number.parseInt(full.slice(index, index + 2), 16);
    return [at(0), at(2), at(4), full.length === 8 ? at(6) / 255 : 1];
  }
  const rgb = RGB.exec(color);
  if (rgb !== null) {
    const [, r = "0", g = "0", b = "0", a] = rgb;
    return [channel(r), channel(g), channel(b), fraction(a)];
  }
  const hsl = HSL.exec(color);
  if (hsl !== null) {
    const [, h = "0", s = "0", l = "0", a] = hsl;
    const hue = Number.parseFloat(h) / 360;
    const sat = Number.parseFloat(s) / 100;
    const light = Number.parseFloat(l) / 100;
    const k = (n: number) => (n + hue * 12) % 12;
    const amount = sat * Math.min(light, 1 - light);
    const f = (n: number) => (light - amount * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))) * 255;
    return [f(0), f(8), f(4), fraction(a)];
  }
  return null;
}

/** Desktop's `color-mix(in srgb, <color> <amount>, transparent)`. */
export function mixAlpha(color: string, amount: number): string {
  const rgba = rgbaOf(color);
  if (rgba === null) return color;
  const [r, g, b, a] = rgba;
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Number((a * amount).toFixed(3))})`;
}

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
const themeKeys = (t: ModTokens): Readonly<Record<string, string>> => ({
  text: t.textPrimary,
  inverseText: t.onPrimary,
  inactive: t.textSecondary,
  inactiveShimmer: t.textMuted,
  subtle: t.textMuted,
  background: t.bgAccent,
  promptBorder: t.borderStrong,
  promptBorderShimmer: t.border,
  error: t.textDanger,
  success: t.textSuccess,
  warning: t.textWarning,
  warningShimmer: t.textWarning,
  claude: t.fillBrand,
  claudeShimmer: t.fillBrandHover,
  clawd_body: t.fillBrand,
  briefLabelClaude: t.fillBrand,
  orange_FOR_SUBAGENTS_ONLY: t.fillBrand,
  permission: t.textAccent,
  permissionShimmer: t.fillAccentHover,
  suggestion: t.textAccent,
  remember: t.textAccent,
  ide: t.textAccent,
  rate_limit_fill: t.fillAccent,
  rate_limit_empty: t.bgAccent,
  briefLabelYou: t.textAccent,
  claudeBlue_FOR_SYSTEM_SPINNER: t.textAccent,
  claudeBlueShimmer_FOR_SYSTEM_SPINNER: t.fillAccentHover,
  autoAccept: t.textPro,
  autoAcceptShimmer: t.textPro,
  skill: t.textPro,
  merged: t.gitMerged,
  effortUltra: t.textPro,
  planMode: t.textSuccess,
  diffAdded: t.gitAdded,
  diffRemoved: t.gitRemoved,
  diffAddedDimmed: t.bgGitAdded,
  diffRemovedDimmed: t.bgGitRemoved,
  diffAddedWord: t.gitAdded,
  diffRemovedWord: t.gitRemoved,
  userMessageBackground: t.surface1,
  userMessageBackgroundHover: t.bgNeutral,
  composerSidebarBackground: t.surface1,
  bashMessageBackgroundColor: t.surface1,
  memoryBackgroundColor: t.surface1,
  clawd_background: t.surface0,
  selectionBg: t.bgAccent,
});

const tokenTables = new WeakMap<ModTokens, Readonly<Record<string, string>>>();
const own = (table: Readonly<Record<string, string>>, key: string) =>
  Object.hasOwn(table, key) ? table[key] : undefined;

/** A mod colour: a theme key, a fixed name, an ANSI name, hex, rgb() or hsl(); else null. */
export function colorOf(name: string, tokens: ModTokens): string | null {
  let table = tokenTables.get(tokens);
  if (table === undefined) {
    table = themeKeys(tokens);
    tokenTables.set(tokens, table);
  }
  return (
    own(table, name) ??
    own(FIXED, name) ??
    own(ANSI, name.replace(/^ansi:/, "")) ??
    (rgbaOf(name) === null ? null : name)
  );
}

const stringColor = (props: Props, key: string, tokens: ModTokens) => {
  const value = props[key];
  return typeof value === "string" ? colorOf(value, tokens) : null;
};
const finite = (props: Props, key: string) => {
  const value = props[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
};
const PERCENT = /^\d+(?:\.\d+)?%$/;
function sized(props: Props, key: string, unit: number): DimensionValue | undefined {
  const value = props[key];
  if (typeof value === "number" && Number.isFinite(value)) return value * unit;
  return typeof value === "string" && PERCENT.test(value)
    ? `${Number.parseFloat(value)}%`
    : undefined;
}

const SIZE_WORDS = new Set(["xs", "sm", "md", "lg", "xl"]);
const isSizeWord = (value: unknown): value is keyof typeof PAD =>
  typeof value === "string" && SIZE_WORDS.has(value);
const MONO_CELLS = {
  across: { xs: 1, sm: 1, md: 2, lg: 3, xl: 4 },
  down: { xs: 0, sm: 0, md: 1, lg: 1, xl: 2 },
} as const;
function spacing(
  props: Props,
  key: string,
  axis: "across" | "down",
  token: "gap" | "pad",
  cell: number,
): number | undefined {
  const value = props[key];
  if (isSizeWord(value) && props.mono !== true) return (token === "gap" ? GAP : PAD)[value];
  const count = isSizeWord(value) ? MONO_CELLS[axis][value] : finite(props, key);
  return count === undefined ? undefined : count * (axis === "across" ? cell : MOD_ROW);
}

function pick<T extends string>(
  props: Props,
  key: string,
  allowed: ReadonlyArray<T>,
): T | undefined {
  const value = props[key];
  return allowed.find((entry) => entry === value);
}

type Align = NonNullable<ViewStyle["alignItems"]>;
type Justify = NonNullable<ViewStyle["justifyContent"]>;
type Direction = NonNullable<ViewStyle["flexDirection"]>;
type Wrap = NonNullable<ViewStyle["flexWrap"]>;
const ALIGN: ReadonlyArray<Align> = ["flex-start", "center", "flex-end", "stretch"];
const SELF: ReadonlyArray<NonNullable<ViewStyle["alignSelf"]>> = [
  "flex-start",
  "center",
  "flex-end",
  "stretch",
  "auto",
];
const DIRECTION: ReadonlyArray<Direction> = ["row", "column", "row-reverse", "column-reverse"];
const WRAP: ReadonlyArray<Wrap> = ["nowrap", "wrap", "wrap-reverse"];
const JUSTIFY: ReadonlyArray<Justify> = [
  "flex-start",
  "center",
  "flex-end",
  "space-between",
  "space-around",
  "space-evenly",
];

export const isRowBox = (props: Props) =>
  !String(props.flexDirection ?? "row").startsWith("column");
export const isAbsolute = (props: Props) => props.position === "absolute";

const clampOffset = (props: Props, key: string) => {
  const value = finite(props, key);
  return value === undefined ? undefined : Math.max(-10_000, Math.min(10_000, value));
};

type Writable<T> = { -readonly [K in keyof T]: T[K] };

/** A Box's props as a view style. */
export function boxStyle(props: Props, tokens: ModTokens, cell: number): ViewStyle {
  const style: Writable<ViewStyle> = {
    flexDirection: pick(props, "flexDirection", DIRECTION) ?? "row",
    flexShrink: finite(props, "flexShrink") ?? 1,
    minWidth: 0,
  };
  const grow = finite(props, "flexGrow");
  if (grow !== undefined) style.flexGrow = grow;
  const wrap = pick(props, "flexWrap", WRAP);
  if (wrap !== undefined) style.flexWrap = wrap;
  const align = pick(props, "alignItems", ALIGN);
  if (align !== undefined) style.alignItems = align;
  const self = pick(props, "alignSelf", SELF);
  if (self !== undefined) style.alignSelf = self;
  const justify = pick(props, "justifyContent", JUSTIFY);
  if (justify !== undefined) style.justifyContent = justify;

  const gapDown = spacing(props, "gap", "down", "gap", cell);
  const gapAcross = spacing(props, "gap", "across", "gap", cell);
  if (gapDown !== undefined) style.rowGap = gapDown;
  if (gapAcross !== undefined) style.columnGap = gapAcross;
  const columnGap = spacing(props, "columnGap", "across", "gap", cell);
  if (columnGap !== undefined) style.columnGap = columnGap;
  const rowGap = spacing(props, "rowGap", "down", "gap", cell);
  if (rowGap !== undefined) style.rowGap = rowGap;

  const width = sized(props, "width", cell);
  if (width !== undefined) style.width = width;
  const height = sized(props, "height", MOD_LINE);
  if (height !== undefined) style.height = height;
  const minWidth = sized(props, "minWidth", cell);
  if (minWidth !== undefined) style.minWidth = minWidth;
  const minHeight = sized(props, "minHeight", MOD_LINE);
  if (minHeight !== undefined) style.minHeight = minHeight;

  const bordered = typeof props.borderStyle === "string" && props.borderStyle !== "";
  if (bordered) {
    style.paddingVertical = PAD.md;
    style.paddingHorizontal = PAD.lg;
  }
  for (const kind of ["margin", "padding"] as const) {
    const token = kind === "margin" ? "gap" : "pad";
    const at = (side: string, axis: "across" | "down") =>
      spacing(props, `${kind}${side}`, axis, token, cell);
    const allDown = at("", "down");
    const allAcross = at("", "across");
    const top = at("Top", "down") ?? at("Y", "down") ?? allDown;
    const bottom = at("Bottom", "down") ?? at("Y", "down") ?? allDown;
    const left = at("Left", "across") ?? at("X", "across") ?? allAcross;
    const right = at("Right", "across") ?? at("X", "across") ?? allAcross;
    if (top !== undefined) style[`${kind}Top`] = top;
    if (bottom !== undefined) style[`${kind}Bottom`] = bottom;
    if (left !== undefined) style[`${kind}Left`] = left;
    if (right !== undefined) style[`${kind}Right`] = right;
  }
  if (bordered) {
    const shape = props.borderStyle;
    const tint = stringColor(props, "borderColor", tokens);
    const base = tint ?? tokens.border;
    style.borderWidth = shape === "bold" ? 2 : shape === "double" ? 3 : 1;
    style.borderRadius = shape === "round" ? MOD_RADIUS + 4 : MOD_RADIUS;
    style.borderColor = props.borderDimColor === true ? mixAlpha(base, 0.6) : base;
  }
  const background = stringColor(props, "backgroundColor", tokens);
  if (background !== null) style.backgroundColor = background;
  if (props.overflow === "hidden") style.overflow = "hidden";
  if (isAbsolute(props)) {
    style.position = "absolute";
    const top = clampOffset(props, "top");
    const bottom = clampOffset(props, "bottom");
    const left = clampOffset(props, "left");
    const right = clampOffset(props, "right");
    if (top !== undefined) style.top = top * MOD_LINE;
    if (bottom !== undefined) style.bottom = bottom * MOD_LINE;
    if (left !== undefined) style.left = left * cell;
    if (right !== undefined) style.right = right * cell;
  }
  if (props.display === "none") style.display = "none";
  return style;
}

const SIZES = ["caption", "footnote", "body", "heading", "title"] as const;
type Weight = "regular" | "medium" | "semibold" | "bold";
const WEIGHTS: ReadonlyArray<Weight> = ["regular", "medium", "semibold", "bold"];
const FONT_WEIGHT = { regular: "400", medium: "500", semibold: "600", bold: "700" } as const;

/** What a Text's dim ink is: its colour at 60 %, or the secondary ink. */
export const dimInk = (tint: string | null, tokens: ModTokens) =>
  tint === null ? tokens.textSecondary : mixAlpha(tint, 0.6);

/** A Text's props as a text style. `null` ink inherits the parent's. */
export function textStyle(props: Props, tokens: ModTokens): TextStyle {
  const style: Writable<TextStyle> = {};
  const tint = stringColor(props, "color", tokens);
  const background = stringColor(props, "backgroundColor", tokens);
  if (props.inverse === true) {
    style.color = background ?? tokens.surface0;
    style.backgroundColor = tint ?? tokens.textPrimary;
    if (props.dimColor === true) style.opacity = 0.6;
  } else {
    const ink = props.dimColor === true ? dimInk(tint, tokens) : tint;
    if (ink !== null) style.color = ink;
    if (background !== null) style.backgroundColor = background;
  }
  const size = pick(props, "size", SIZES);
  if (size !== undefined) {
    style.fontSize = MOD_TYPE[size].fontSize;
    style.lineHeight = MOD_TYPE[size].lineHeight;
  }
  const weight = pick(props, "weight", WEIGHTS) ?? (props.bold === true ? "semibold" : undefined);
  if (weight !== undefined) {
    style.fontWeight = FONT_WEIGHT[weight];
    style.fontFamily = tokens.fonts[weight];
  }
  if (size === "title" && weight === undefined) {
    style.fontWeight = FONT_WEIGHT.semibold;
    style.fontFamily = tokens.fonts.semibold;
  }
  if (props.mono === true) style.fontFamily = tokens.mono;
  if (props.tabular === true) style.fontVariant = ["tabular-nums"];
  if (props.italic === true) style.fontStyle = "italic";
  const underline = props.underline === true;
  const strike = props.strikethrough === true;
  if (underline || strike) {
    style.textDecorationLine =
      underline && strike ? "underline line-through" : underline ? "underline" : "line-through";
  }
  return style;
}

/** How a Text wraps: lines to keep and where to cut, from `wrap` and `maxLines`. */
export function textWrap(props: Props): {
  readonly numberOfLines?: number;
  readonly ellipsizeMode?: "head" | "middle" | "tail" | "clip";
} {
  const wrap = props.wrap;
  if (wrap === undefined || wrap === "wrap") {
    const lines = props.maxLines;
    return typeof lines === "number" && Number.isInteger(lines) && lines > 0
      ? { numberOfLines: lines, ellipsizeMode: "tail" }
      : {};
  }
  if (wrap === "clip") return { numberOfLines: 1, ellipsizeMode: "clip" };
  if (wrap === "truncate-start") return { numberOfLines: 1, ellipsizeMode: "head" };
  if (wrap === "truncate-middle") return { numberOfLines: 1, ellipsizeMode: "middle" };
  return { numberOfLines: 1, ellipsizeMode: "tail" };
}
