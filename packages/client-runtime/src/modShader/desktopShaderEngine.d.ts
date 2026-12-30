// Types for desktopShaderEngine.js, the shader engine ported from Claude Desktop 7.37095.0.

/** What the GPU probe found: `unsure` asks again once the shader has run a while. */
export type GpuSpeed = "fast" | "weak" | "unsure";

/** One compiled pass, in the order the shader runs them. */
export type CompiledPass =
  /** The picture: what shows over the Svg, premultiplied. */
  | { readonly glsl: string; readonly samples: readonly string[] }
  /** A buffer, with its fragment shader when it has a body. */
  | {
      readonly id: string;
      readonly size?: readonly [number, number];
      readonly scale?: number;
      readonly float?: 16 | 32;
      readonly filter?: "linear" | "nearest" | "mipmap";
      readonly wrap?: "clamp" | "repeat";
      readonly glsl?: string;
      readonly samples?: readonly string[];
      readonly repeat?: number;
      readonly once?: boolean;
    }
  /** A table, uploaded once as a texture. */
  | {
      readonly id: string;
      readonly size: readonly [number, number];
      readonly float: 32;
      readonly filter: "nearest";
      readonly data: readonly number[];
      readonly lanes: number;
      readonly isInt: boolean;
    }
  /** Shapes: `vertex` places them, `glsl` paints them into `into`. */
  | {
      readonly into: string;
      readonly draw: "triangles" | "strip" | "points" | "lines";
      readonly count: number;
      readonly instances: number;
      readonly cover: number;
      readonly blend: "over" | "add";
      readonly clear: boolean;
      readonly vertex: string;
      readonly glsl?: string;
      readonly samples: readonly string[];
    };

export type CompiledShader = {
  readonly fps: 30 | 60;
  readonly passes: readonly CompiledPass[];
  /** Each value's uniform (`v0`, `v1`, ...) at its low end. */
  readonly values: Readonly<Record<string, number>>;
};

/** Why the engine refused a shader, and where. */
export type ShaderRefusal = {
  readonly refused: string;
  readonly pass?: number;
  readonly stage?: "place" | "color";
  readonly step?: number;
};

/** Compiles a `Shader` element's `ir` to GLSL ES 3.00, as Desktop's worker does. */
export function compileShaderIr(ir: unknown): CompiledShader | ShaderRefusal;

/** What a page sends the engine. Desktop's main thread sends the same. */
export type EngineMessage =
  | {
      readonly kind: "start";
      readonly canvas: OffscreenCanvas | HTMLCanvasElement;
      /** The `Shader` element's props as the CLI sends them. */
      readonly shader: { readonly ir: unknown; readonly values?: readonly number[] | undefined };
      readonly gpu: GpuSpeed | undefined;
      readonly carried: unknown;
      readonly isFrosted: boolean;
    }
  | { readonly kind: "gpu"; readonly gpu: GpuSpeed | undefined }
  | {
      readonly kind: "stage";
      readonly stage: {
        readonly width: number;
        readonly height: number;
        readonly ratio: number;
        readonly isPictured: boolean;
        /** The prompt box: left, top, width, height in points from the backdrop's corner. */
        readonly composer: readonly [number, number, number, number] | undefined;
        readonly veils: readonly unknown[];
      };
    }
  | { readonly kind: "pause"; readonly isPaused: boolean }
  | { readonly kind: "underlay"; readonly picture: ImageBitmap; readonly isMoving: boolean }
  | { readonly kind: "values"; readonly values: readonly number[] | undefined }
  | {
      readonly kind: "point";
      readonly id: number;
      readonly x: number;
      readonly y: number;
      readonly isPressed: boolean;
      readonly isOverApp: boolean;
    }
  | { readonly kind: "lift"; readonly id: number | undefined }
  | { readonly kind: "part" };

/**
 * What the engine answers: a word for its state, the canvas size it drew at, the state to carry
 * into the next engine, or a small picture of the frame for frosted glass.
 */
export type EngineReply =
  | "drawn"
  | "fit"
  | "unfit"
  | "refused"
  | "flash"
  | "slow"
  | "lost"
  | GpuSpeed
  | readonly [number, number]
  | { readonly carried: unknown }
  | ImageData;

/** One engine per canvas: hand it each message; it answers through `post`. */
export function createBackdropEngine(
  post: (reply: EngineReply) => void,
): (message: EngineMessage) => void;
