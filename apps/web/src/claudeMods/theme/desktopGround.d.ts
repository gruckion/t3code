import type { CSSProperties } from "react";

export interface StillGroundPath {
  readonly d: string;
  readonly color: string;
  readonly strokeWidth?: number;
}

export interface StillGround {
  readonly style: CSSProperties;
  readonly drawing?: {
    readonly width: number;
    readonly height: number;
    readonly paths: ReadonlyArray<StillGroundPath>;
    readonly tile?: { readonly width: number; readonly height: number };
  };
}

/** A theme's still `backdrop`, or null when it holds a value outside ThemeGround. */
export function parseStillGround(backdrop: unknown): StillGround | null;
