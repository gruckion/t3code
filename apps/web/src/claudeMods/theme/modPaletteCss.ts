import { getThemeColorVariable, THEME_COLOR_ROLES, type ThemeColorRole } from "~/themePalette";

import type { ModPaletteTable } from "./desktopPalette.js";

/** Which of Desktop's tokens paints each of T3's color roles. */
const ROLE_TOKENS: Readonly<Record<ThemeColorRole, string>> = {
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

/** The four message colors `colors.inputs` gives per mode (Desktop's `gn`), as six-digit hex. */
export interface MessageColors {
  readonly light: Readonly<Record<string, string>>;
  readonly dark: Readonly<Record<string, string>>;
}

const tokensCss = (tokens: Readonly<Record<string, string>>) =>
  Object.entries(tokens)
    .map(([token, value]) => `--cds-${token}:${value};`)
    .join("");

/**
 * The page's colors under a mod palette: every --cds-* token per mode, and T3's roles read from
 * them. `!important` wins over the inline roles T3's own theme sets on <html>.
 */
export function paletteDocumentCss(table: ModPaletteTable, messageColors: MessageColors): string {
  // T3 colors its user bubble's text as its own role; Desktop's text-primary is its default.
  const modeCss = (mode: "light" | "dark") => {
    const primary = table[mode]["text-primary"];
    const own = primary === undefined ? {} : { "text-user-message": primary };
    return tokensCss({ ...table[mode], ...own, ...messageColors[mode] });
  };
  const roles = THEME_COLOR_ROLES.map(
    (role) => `${getThemeColorVariable(role)}:var(--cds-${ROLE_TOKENS[role]}) !important;`,
  ).join("");
  return `html[data-mod-palette]{${modeCss("light")}${roles}}html[data-mod-palette].dark{${modeCss("dark")}}`;
}

/** The same tokens inside a mod surface's shadow root, after Desktop's stock tokens. */
export function paletteShadowCss(table: ModPaletteTable, messageColors: MessageColors): string {
  return `:host{${tokensCss({ ...table.light, ...messageColors.light })}}:host-context(.dark){${tokensCss({ ...table.dark, ...messageColors.dark })}}`;
}
