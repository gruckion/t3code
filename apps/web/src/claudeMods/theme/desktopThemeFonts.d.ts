/** Types for the verbatim port of Claude Desktop's theme style fonts (`desktopThemeFonts.js`). */

/** A `Theme` render request for one chunk of a font, as Desktop sends it. */
export interface FontChunkRequest {
  readonly surface: "desktop";
  readonly component: "Theme";
  /** `font:<id>:<chunk>`. */
  readonly requestId: string;
  readonly props: Readonly<Record<string, unknown>>;
}

/** One font the style names, loaded and checked. */
export interface ThemeFont {
  /** The family the style's rules name. */
  readonly family: string;
  /** The `mod-font-<uuid>` name it loads under, so it never shadows an installed font. */
  readonly privateName: string;
  /** 400, 500, 600 or 700, else "auto". */
  readonly weight: string;
  readonly isItalic: boolean;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

/** The empty font list Desktop shares. */
export const noThemeFonts: ReadonlyArray<ThemeFont>;

/**
 * Fetches the first four fonts of a style's `fonts` list in chunks; a font that fails or is
 * refused drops out. `isCancelled` stops the fetch between chunks.
 */
export function loadThemeFonts(
  ask: (request: FontChunkRequest) => Promise<{ readonly props?: unknown } | undefined>,
  fonts: ReadonlyArray<unknown>,
  isCancelled: () => boolean,
): Promise<ReadonlyArray<ThemeFont>>;

/** Why a font file is refused, or undefined when it is one outline font Desktop takes. */
export function fontRefusal(bytes: Uint8Array): string | undefined;
