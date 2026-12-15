import type { ThemeColorRole, ThemeColors } from "@t3tools/shared/themePalettes";
import { Record as Rec } from "effect";

import type { ModPalette, ModPaletteTable } from "./desktopPalette.js";

export {
  type ModPalette,
  type ModPaletteTable,
  paletteTable,
  parseModPalette,
  restoreModPalette,
  warnRefusedPalette,
} from "./desktopPalette.js";

export type ModThemeMode = "light" | "dark";
type Props = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Props =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const HEX = /^#[0-9a-f]{6}$/i;
const MESSAGE_COLORS = [
  "bg-user-message",
  "bg-assistant-message",
  "text-user-message",
  "text-assistant-message",
];

/** Desktop's `Tb ?? wb`: the mode a theme asks for, or the one mode its colors cover. */
export function themeMode(props: Props): ModThemeMode | undefined {
  const asked = props.overrideColorScheme;
  if (asked === "light" || asked === "dark") return asked;
  const inputs = isRecord(props.colors) ? props.colors.inputs : undefined;
  if (!isRecord(inputs) || isRecord(inputs.light) === isRecord(inputs.dark)) return undefined;
  return isRecord(inputs.light) ? "light" : "dark";
}

/** Desktop's `Db`: no colors when the asked mode and the colors' one mode disagree. */
export function themeColors(props: Props): unknown {
  const asked = props.overrideColorScheme;
  const askedMode = asked === "light" || asked === "dark" ? asked : undefined;
  const inputs = isRecord(props.colors) ? props.colors.inputs : undefined;
  const onlyMode =
    !isRecord(inputs) || isRecord(inputs.light) === isRecord(inputs.dark)
      ? undefined
      : isRecord(inputs.light)
        ? "light"
        : "dark";
  return askedMode !== undefined && onlyMode !== undefined && askedMode !== onlyMode
    ? undefined
    : props.colors;
}

/** The four message colors `colors.inputs` gives per mode (Desktop's `gn`), as six-digit hex. */
export interface MessageColors {
  readonly light: Readonly<Record<string, string>>;
  readonly dark: Readonly<Record<string, string>>;
}

/** Desktop's `gn`: the message colors a parsed palette's inputs give for `mode`. */
export function messageColorsOf(
  colors: unknown,
  palette: ModPalette | null,
  mode: ModThemeMode,
): Readonly<Record<string, string>> {
  const inputs = isRecord(colors) && isRecord(colors.inputs) ? colors.inputs[mode] : undefined;
  if (palette === null || !isRecord(inputs)) return {};
  return Object.fromEntries(
    MESSAGE_COLORS.flatMap((name) => {
      const value = inputs[name];
      return typeof value === "string" && HEX.test(value) ? [[name, value]] : [];
    }),
  );
}

/** Which of Desktop's tokens paints each of T3's color roles. */
export const MOD_PALETTE_ROLE_TOKENS: Readonly<Record<ThemeColorRole, string>> = {
  canvas: "surface-0",
  chrome: "surface-0",
  toolbar: "surface-0",
  toolbarForeground: "text-primary",
  toolbarBorder: "border",
  toolbarControl: "surface-2",
  toolbarControlForeground: "text-primary",
  toolbarControlHover: "fill-ghost-hover",
  surface: "surface-2",
  surfaceRaised: "surface-1",
  surfaceOverlay: "surface-popover",
  text: "text-primary",
  textMuted: "text-muted",
  border: "border",
  input: "border-strong",
  focus: "fill-accent",
  accent: "fill-accent",
  accentForeground: "on-accent",
  secondary: "fill-secondary",
  secondaryForeground: "text-primary",
  muted: "surface-1",
  mutedForeground: "text-muted",
  placeholder: "text-muted",
  secondaryLabel: "text-secondary",
  iconMuted: "text-muted",
  error: "fill-danger",
  errorForeground: "text-danger",
  errorSurface: "bg-danger",
  warning: "fill-warning",
  warningForeground: "text-warning",
  warningSurface: "bg-warning",
  update: "fill-accent",
  updateForeground: "text-accent",
  updateSurface: "bg-accent",
  accentSurface: "fill-ghost-hover",
  accentSurfaceForeground: "text-primary",
  messageSurface: "bg-user-message",
  messageForeground: "text-user-message",
  messageAction: "fill-accent",
  messageActionForeground: "on-accent",
  messageActionHover: "fill-accent-hover",
  codeBackground: "surface-1",
  codeForeground: "text-primary",
  searchMatchBackground: "bg-highlight",
  searchMatchForeground: "text-primary",
  searchMatchActiveBackground: "fill-warning",
  searchMatchActiveForeground: "on-warning",
  sidebar: "surface-1",
  sidebarForeground: "text-primary",
  sidebarMutedForeground: "text-secondary",
  sidebarControlSurface: "fill-secondary",
  sidebarRowHover: "fill-ghost-hover",
  sidebarRowActive: "fill-ghost-selected",
  sidebarRowSelected: "fill-ghost-selected",
  sidebarBorder: "border",
  terminalBackground: "surface-0",
  terminalForeground: "text-primary",
  terminalCursor: "text-primary",
  terminalSelection: "bg-accent",
  terminalScrollbar: "border-strong",
  terminalScrollbarHover: "border-stronger",
};

/**
 * Every token a palette paints in `mode`, with the message colors over it. T3 colors its user
 * bubble's text as its own role; Desktop's text-primary is its default.
 */
export function modPaletteTokens(
  table: ModPaletteTable,
  messageColors: MessageColors,
  mode: ModThemeMode,
): Readonly<Record<string, string>> {
  const primary = table[mode]["text-primary"];
  return {
    ...table[mode],
    ...(primary === undefined ? {} : { "text-user-message": primary }),
    ...messageColors[mode],
  };
}

const isComplete = <K extends string>(
  record: Readonly<Record<K, string | undefined>>,
): record is Readonly<Record<K, string>> =>
  Object.values(record).every((value) => typeof value === "string");

/** T3's color roles under a palette in `mode`, or null when the palette leaves one unset. */
export function modPaletteThemeColors(
  table: ModPaletteTable,
  messageColors: MessageColors,
  mode: ModThemeMode,
): ThemeColors | null {
  const tokens = modPaletteTokens(table, messageColors, mode);
  const roles = Rec.map(MOD_PALETTE_ROLE_TOKENS, (token) => tokens[token]);
  return isComplete(roles) ? roles : null;
}
