/** Types for the verbatim port of Desktop's backdrop tree helpers (`desktopBackdropTree.js`). */
import type { ModUiNode } from "@t3tools/contracts/modUi";

import type { ImageFrost } from "./desktopMovingBackdrop.js";

export function createImageFrost(): ImageFrost;
/** The Svg source a tree is, through boxes of one child. */
export function loneSvgSource(tree: ModUiNode): string | undefined;
/** True for the Svgs Desktop ships, which may move on their own. */
export function isKnownMovingSvg(tree: ModUiNode): boolean;
/** The tree with every Svg held still and every other moving part removed. */
export function stillTree(tree: ModUiNode): ModUiNode;
/** The tree as drawn while motion is on: Desktop's own Svgs move, all others are held still. */
export function movingTree(tree: ModUiNode): ModUiNode;
/** The markup to play for a lone moving Svg, or null. */
export function movingMarkup(tree: ModUiNode): string | null;
/** Shapes a tree with `shape`; a tree with a Shader is held still instead. */
export function shapeWith(shape: (tree: ModUiNode) => ModUiNode): (tree: ModUiNode) => ModUiNode;
