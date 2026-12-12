/** Types for the verbatim port of the pieces Desktop's moving backdrop shares (`desktopBackdropShared.js`). */

/** The window that holds `node`, or the page's own. */
export function windowOf(node: Node | null | undefined): Window & typeof globalThis;
export function windowOrNull(node: Node | null | undefined): (Window & typeof globalThis) | null;
export function resizeObserverOf(node: Node | null | undefined): typeof ResizeObserver;
/** True when WebGL draws in software (SwiftShader, llvmpipe and the like). */
export function isSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean;
/** The browser engine, as Desktop names it. */
export function engineOf(navigator: Navigator): "chromium" | "safari" | "firefox" | "other";
export function setCssText(element: Element & ElementCSSInlineStyle, text: string): void;

/** The text color and font a moving Svg takes from the page. */
export interface TextLook {
  readonly color: string;
  readonly font: string;
}
export function textLookOf(element: Element): () => TextLook | null;
/** The Svg with the page's text color and font on its root, unless it sets its own. */
export function withTextLook(markup: string, look: TextLook): string;

/** A grid of reads across a frame. */
export interface ReadGrid {
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly top: number;
  readonly cols: number;
  readonly rows: number;
}
export const smallGrid: ReadGrid;
export function randomGrid(seeds?: readonly number[]): ReadGrid;
/** Each of the 256 levels as an opaque grey, RGBA. */
export const levels: Uint8ClampedArray;
export function svgDataUrl(markup: string): string;
export const covers: WeakMap<Element, (isKept: boolean) => unknown>;
