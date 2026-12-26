import type { ModUiShaderProps, ModUiSvgNode } from "@t3tools/contracts/modUi";
import type { ThemeColors } from "@t3tools/shared/themePalettes";
import { useSyncExternalStore } from "react";

import type { MobileThemeAppearance } from "../../lib/mobileTheme";

/** A theme's backdrop: its Svg, with the Shader that plays over it when it has one. */
export interface ModBackdrop {
  readonly shader: ModUiShaderProps | null;
  readonly svg: ModUiSvgNode["props"];
}

/** What an open thread's `$.theme.set` puts over the person's own theme. */
export interface ModThemeOverride {
  /** The mode the theme holds the app in, else the person's own. */
  readonly mode: MobileThemeAppearance | null;
  /** The palette's colors per mode, else the person's own theme's. */
  readonly colors: Readonly<Record<MobileThemeAppearance, ThemeColors>> | null;
  /** Drawn behind the conversation. */
  readonly backdrop: ModBackdrop | null;
}

let current: ModThemeOverride | null = null;
const listeners = new Set<() => void>();

/** Sets the override; null puts the person's own theme back. */
export function setModThemeOverride(next: ModThemeOverride | null): void {
  if (Object.is(next, current)) return;
  current = next;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const read = () => current;

export function useModThemeOverride(): ModThemeOverride | null {
  return useSyncExternalStore(subscribe, read, read);
}
