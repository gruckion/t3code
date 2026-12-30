import {
  compileShaderIr,
  type CompiledShader,
  type ShaderRefusal,
} from "@t3tools/client-runtime/mod-shader-engine";

export type ShaderUniform = {
  readonly type: string;
  readonly name: string;
  readonly length?: number;
};

export type ShaderGraph = CompiledShader & {
  /** The picture pass's fragment source: what shows over the Svg. */
  readonly glsl: string;
  /** Every uniform the passes declare, once each. */
  readonly uniforms: readonly ShaderUniform[];
};

const UNIFORM = /\buniform\s+(\w+)\s+(\w+)(?:\[(\d+)\])?;/g;

/**
 * Compiles a `Shader` element's `ir` (the expression graph the CLI sends) to GLSL ES 3.00
 * exactly as Claude Desktop does, or says why Desktop would refuse it.
 */
export function compileShaderGraph(ir: unknown): ShaderGraph | ShaderRefusal {
  const compiled = compileShaderIr(ir);
  if ("refused" in compiled) return compiled;
  const sources = compiled.passes.flatMap((pass) => [
    ...("glsl" in pass && pass.glsl !== undefined ? [pass.glsl] : []),
    ...("vertex" in pass ? [pass.vertex] : []),
  ]);
  const uniforms = new Map<string, ShaderUniform>();
  for (const source of sources) {
    for (const [, type, name, length] of source.matchAll(UNIFORM)) {
      if (type === undefined || name === undefined || uniforms.has(name)) continue;
      uniforms.set(
        name,
        length === undefined ? { type, name } : { type, name, length: Number(length) },
      );
    }
  }
  const picture = compiled.passes.find(
    (pass) => "samples" in pass && !("id" in pass) && !("into" in pass),
  );
  return {
    ...compiled,
    glsl:
      picture !== undefined && "glsl" in picture && picture.glsl !== undefined ? picture.glsl : "",
    uniforms: [...uniforms.values()],
  };
}
