import { useSyncExternalStore } from "react";

import type { ThemeSound } from "./desktopSound.js";

/** A value ModTheme sets and the rows, the header and mod surfaces read. */
function createSignal<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    read: () => value,
    set: (next: T) => {
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** A mod theme's style draws the open thread's messages, so each row carries its variant. */
export const themeStyleOn = createSignal(false);
/** The open thread's theme sound, for the header's speaker control. */
export const themeSoundNow = createSignal<ThemeSound | null>(null);

export function useThemeStyleOn(): boolean {
  return useSyncExternalStore(themeStyleOn.subscribe, themeStyleOn.read, () => false);
}

export function useThemeSoundNow(): ThemeSound | null {
  return useSyncExternalStore(themeSoundNow.subscribe, themeSoundNow.read, () => null);
}

let paletteSheet: CSSStyleSheet | null = null;
/** The mod palette's tokens inside every mod surface's shadow root; empty with no palette. */
export function paletteShadowSheet(): CSSStyleSheet {
  paletteSheet ??= new CSSStyleSheet();
  return paletteSheet;
}
