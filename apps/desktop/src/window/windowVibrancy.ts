import type { BrowserWindow } from "electron";

const glassWindows = new WeakSet<BrowserWindow>();

export function windowBackground(window: BrowserWindow, dark: boolean) {
  return glassWindows.has(window) ? "#00000000" : dark ? "#000000" : "#ffffff";
}

export function setWindowVibrancy(window: BrowserWindow, enabled: boolean, dark: boolean) {
  if (enabled) glassWindows.add(window);
  else glassWindows.delete(window);
  window.setVibrancy(enabled ? "under-window" : null);
  window.setBackgroundColor(windowBackground(window, dark));
}
