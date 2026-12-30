/** Types for the verbatim port of Desktop's backdrop flash hold (`desktopFlashHold.js`). */

/** Why the backdrop's look is about to change. */
export type HoldReason = "covered" | "back" | "theme" | "look" | "ground";

/** Admits a moving backdrop's frames only while they stay under the flash limits. */
export interface FlashHold {
  /** Counts a change the hold did not see coming, such as the still tree showing again. */
  readonly charge: (reason?: HoldReason) => void;
  /** Runs `change` once the hold lets the look change; returns the undo. */
  readonly leave: (change: () => void, reason: HoldReason) => () => void;
  readonly close: () => void;
}

/** The hold for `ground`, made once and kept on it. */
export function holdOf(ground: Element, layer: HTMLElement): FlashHold;
/** Ties the hold to the backdrop layer; returns the undo. */
export function attachHold(ground: Element, layer: HTMLElement, hold: FlashHold): () => void;
