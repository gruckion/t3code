/** Types for the verbatim port of Claude Desktop's theme style (`desktopThemeStyle.js`). */

/** A `style` attribute once parsed: each key's rules, opaque to T3. */
export type ParsedThemeStyle = { readonly __parsedThemeStyle: true };

/** Parses a theme's `style`, or says in words why it refuses it. */
export function parseThemeStyle(style: unknown): ParsedThemeStyle | string;

export interface ThemeStyleContext {
  /** The four message colors `colors.inputs` gives for the mode, as six-digit hex. */
  readonly messageColors: Readonly<Record<string, string>>;
  /** A token's literal color in the current mode, such as `#f9f9f9` or `rgba(0, 0, 0, 0.9)`. */
  readonly literalOf: (token: string) => string;
  /** A theme font's family mapped to the private name it loaded under. */
  readonly fontNames: ReadonlyMap<string, string>;
  /** The person's accessibility font stands over the theme's. */
  readonly keepsOwnFont: boolean;
  /** The style was made for the other mode, so its colors stay out. */
  readonly isForOtherMode: boolean;
  /** A backdrop draws behind the conversation. */
  readonly isOverBackdrop: boolean;
}

export interface ThemeStyleVariables {
  /** `--engine-*` custom properties for the transcript. */
  readonly variables: ReadonlyMap<string, string>;
  /** The `data-engine-style` marks, such as `user-2 user-box`. */
  readonly marks: string;
  readonly isTilted: boolean;
  /** A rule's color fell under 3:1 and was dropped. */
  readonly hasRefusal: boolean;
}

export function themeStyleVariables(
  style: ParsedThemeStyle,
  context: ThemeStyleContext,
): ThemeStyleVariables;

/** A message's `data-engine-styled` value: its kind and its pick among 2, 3 or 4 rules. */
export function styledVariant(
  site: { readonly component: string; readonly requestId: string } | null,
): string | undefined;

/** Tilts rotated messages under `root` by at most what their size allows; returns the undo. */
export function tiltMessages(root: Element): () => void;
