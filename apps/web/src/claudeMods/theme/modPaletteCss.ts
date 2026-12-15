import {
  MOD_PALETTE_ROLE_TOKENS,
  type MessageColors,
  type ModPaletteTable,
  modPaletteTokens,
} from "@t3tools/client-runtime/mod-palette";

import { getThemeColorVariable, THEME_COLOR_ROLES } from "~/themePalette";

export type { MessageColors };

const tokensCss = (tokens: Readonly<Record<string, string>>) =>
  Object.entries(tokens)
    .map(([token, value]) => `--cds-${token}:${value};`)
    .join("");

/**
 * The page's colors under a mod palette: every --cds-* token per mode, and T3's roles read from
 * them. `!important` wins over the inline roles T3's own theme sets on <html>.
 */
export function paletteDocumentCss(table: ModPaletteTable, messageColors: MessageColors): string {
  const modeCss = (mode: "light" | "dark") =>
    tokensCss(modPaletteTokens(table, messageColors, mode));
  const roles = THEME_COLOR_ROLES.map(
    (role) =>
      `${getThemeColorVariable(role)}:var(--cds-${MOD_PALETTE_ROLE_TOKENS[role]}) !important;`,
  ).join("");
  return `html[data-mod-palette]{${modeCss("light")}${roles}}html[data-mod-palette].dark{${modeCss("dark")}}`;
}

/** The same tokens inside a mod surface's shadow root, after Desktop's stock tokens. */
export function paletteShadowCss(table: ModPaletteTable, messageColors: MessageColors): string {
  return `:host{${tokensCss({ ...table.light, ...messageColors.light })}}:host-context(.dark){${tokensCss({ ...table.dark, ...messageColors.dark })}}`;
}
