/** Types for the verbatim port of Desktop's moving backdrop and frost (`desktopMovingBackdrop.js`). */
import type { ModUiNode, ModUiShaderProps, ModUiSvgNode } from "@t3tools/contracts/modUi";

import type { FlashHold } from "./desktopFlashHold.js";

/** The colors in a computed `background-image`. */
export const veilColors: RegExp;
/** The 256 levels of `color` laid over each grey, read back through `ink`. */
export function levelsOf(ink: CanvasRenderingContext2D, color: string): Uint8ClampedArray;
/** The Svg a moving backdrop may play: cleaned markup, and whether it animates. */
export function checkSvg(
  source: string,
): { readonly markup: string; readonly isMoving: boolean } | null;
/** False, with one warning per limit, when an Svg is past a size or nesting limit. */
export function isWithinLimits(source: string): boolean;
/** The Svg sized to `width` by `height` points. */
export function sizeSvg(markup: string, width: number, height: number): string;
/** The Svg held to one color scheme. */
export function pinColorScheme(markup: string, scheme: "light" | "dark"): string;
/** A `Shader` fragment and its one Svg, through boxes of one child. */
export function shaderAndSvgOf(
  tree: ModUiNode,
): { readonly shader: ModUiShaderProps; readonly svg: ModUiSvgNode } | null;
/** The tree with each Shader fragment replaced by its Svg. */
export function withShaderAsSvg(tree: ModUiNode): ModUiNode;
/** Sets `name` on `element` while any caller holds it; the undo says whether it came off. */
export function markOnce(element: Element, name: string): () => boolean;

/** GPU-frosted panes under the sidebar, title bar and other glass parts. */
export interface Frost {
  readonly paint: (picture: CanvasImageSource, width: number, height: number) => void;
  readonly close: () => void;
}
/** Frost for the glass under `root`, its panes placed after `after`. */
export function createFrost(root: Element, after: HTMLCanvasElement | HTMLImageElement): Frost;

/** The frost a moving Svg paints from its small copy of each shown frame. */
export interface ImageFrost {
  readonly paint: (
    image: HTMLImageElement,
    copy: ImageData | null,
    at: number,
    wantsCopy: (isDue: boolean, hasCopy: boolean, isFirst: boolean) => boolean,
  ) => void;
  readonly isDue: (at: number) => boolean;
  readonly close: () => void;
}

/** The canvas a moving Svg's admitted frames show on, kept across scenes. */
export interface BackdropScreen {
  readonly close: (
    hold: FlashHold,
    onBack: (() => void) | undefined,
    onClosed?: () => void,
  ) => boolean;
}
export function createScreen(): BackdropScreen;

/** Plays a moving Svg through the hold; returns the stop. */
export function playMovingSvg(options: {
  readonly image: HTMLImageElement;
  readonly box: HTMLElement;
  readonly markup: string;
  readonly asked: string;
  readonly frost: ImageFrost | null;
  readonly screen: BackdropScreen;
  readonly hold: FlashHold;
  readonly onPlaying: () => void;
  /** `willReturn`: the Svg plays again by itself once the hold allows it. */
  readonly onGoStill: (willReturn: boolean) => void;
}): () => void;
