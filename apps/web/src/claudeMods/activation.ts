/**
 * Desktop counts a press on a mod's control as the person's activation for 10 s (`Ne()` in
 * Desktop's main process); `$.ui.copy` works only inside that window.
 */
const ACTIVATION_MS = 10_000;
let pressedAt = Number.NEGATIVE_INFINITY;

export function notePress(): void {
  pressedAt = Date.now();
}

export function pressedRecently(): boolean {
  return Date.now() - pressedAt < ACTIVATION_MS;
}
