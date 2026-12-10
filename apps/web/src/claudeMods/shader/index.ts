import type { ModUiShaderProps } from "@t3tools/contracts";

/**
 * Draws a mod's Shader backdrop into `host` and returns a disposer. Placeholder until the
 * WebGL shader port lands: it draws nothing.
 */
export function renderShader(_props: ModUiShaderProps, _host: HTMLElement): () => void {
  return () => {};
}
