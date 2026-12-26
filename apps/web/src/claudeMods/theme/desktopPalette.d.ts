/** Types for the verbatim port of Claude Desktop's palette parser (`desktopPalette.js`). */

/** A palette as Desktop holds it once parsed: every ramp filled for both modes. */
export interface ModPalette {
  readonly v: 1;
  readonly id: string;
  readonly label: string;
  readonly inputs: {
    readonly light: Readonly<Record<string, string>>;
    readonly dark: Readonly<Record<string, string>>;
  };
  readonly codeTheme?: { readonly light?: string; readonly dark?: string };
}

/** Every --cds-* token (without the prefix) in each mode, as CSS color values. */
export interface ModPaletteTable {
  readonly light: Readonly<Record<string, string>>;
  readonly dark: Readonly<Record<string, string>>;
}

/**
 * Desktop's `ModPaletteHold` reading of a theme's `colors`: the parsed palette, or null when
 * it is not a palette or a text token falls under 3:1 (the person's own colors then show).
 */
export function parseModPalette(colors: unknown): ModPalette | null;

/** The tokens a palette paints, light and dark. */
export function paletteTable(palette: ModPalette | null): ModPaletteTable;

/** A palette restored from storage, or null. */
export function restoreModPalette(stored: unknown): ModPalette | null;

/** Logs once that a mod's palette was refused. */
export function warnRefusedPalette(): void;
