import { describe, expect, it } from "vite-plus/test";

import { compileShaderGraph } from "./compileShaderGraph";
import beamDesktop from "./fixtures/beam.desktop.json";
import beam from "./fixtures/beam.shader.json";
import everyDesktop from "./fixtures/every.desktop.json";
import every from "./fixtures/every.shader.json";
import skyDesktop from "./fixtures/sky.desktop.json";
import sky from "./fixtures/sky.shader.json";
import starsDesktop from "./fixtures/stars.desktop.json";
import stars from "./fixtures/stars.shader.json";
import trailDesktop from "./fixtures/trail.desktop.json";
import trail from "./fixtures/trail.shader.json";

// Each `*.shader.json` is a Shader element's props as Claude Code 2.1.341 sent them for the file
// in fixtures/source; each `*.desktop.json` is what Claude Desktop 7.37095.0's own worker
// compiled from it.
const SHADERS = [
  { name: "sky", props: sky, desktop: skyDesktop },
  { name: "beam", props: beam, desktop: beamDesktop },
  { name: "trail", props: trail, desktop: trailDesktop },
  { name: "stars", props: stars, desktop: starsDesktop },
  { name: "every", props: every, desktop: everyDesktop },
];

// The graph's ops and inputs, as claude-code.d.ts's 'claude-code/shader' compiles to them.
const OPS =
  "add sub mul div neg abs sign floor trunc fract sqrt sin cos exp log tanh min max step mod quot rem pow atan mix clamp smoothstep dx dy fwidth lt le eq and or xor shl shr ushr not toInt signed unsigned select dot length normalize input value int pointer swizzle vector at sample size row if loop".split(
    " ",
  );
const INPUTS =
  "time dt frame fresh turn still size res px composer pointerCount pixel uv point cell vertex instance coord a b".split(
    " ",
  );

function collect(node: unknown, ops: Set<string>, inputs: Set<string>) {
  if (Array.isArray(node)) {
    const [head, input] = node;
    if (typeof head === "string") ops.add(head);
    if (head === "input" && typeof input === "string") inputs.add(input);
    for (const child of node) collect(child, ops, inputs);
  } else if (typeof node === "object" && node !== null) {
    for (const child of Object.values(node)) collect(child, ops, inputs);
  }
}

describe("compileShaderGraph", () => {
  it.each(SHADERS)("compiles $name to the GLSL Claude Desktop does", ({ props, desktop }) => {
    const graph = compileShaderGraph(props.ir);
    if ("refused" in graph) throw new Error(graph.refused);
    expect(
      JSON.parse(JSON.stringify({ fps: graph.fps, passes: graph.passes, values: graph.values })),
    ).toEqual(desktop);
  });

  it("the fixtures between them use every op and input", () => {
    const ops = new Set<string>();
    const inputs = new Set<string>();
    for (const { props } of SHADERS) collect(props.ir.passes, ops, inputs);
    expect(OPS.filter((op) => !ops.has(op))).toEqual([]);
    expect(INPUTS.filter((input) => !inputs.has(input))).toEqual([]);
  });

  it("gives the picture's source and the uniforms the shader reads", () => {
    const graph = compileShaderGraph(beam.ir);
    if ("refused" in graph) throw new Error(graph.refused);
    expect(graph.glsl).toMatch(/^#version 300 es\n/);
    expect(graph.glsl).toContain("void mainImage(out vec4 color, in vec2 pixel) {");
    expect(graph.uniforms).toEqual(
      expect.arrayContaining([
        { type: "float", name: "iTime" },
        { type: "vec4", name: "iPointer", length: 4 },
        { type: "sampler2D", name: "iScene" },
        { type: "float", name: "v0" },
        { type: "float", name: "v2" },
      ]),
    );
    expect(graph.values).toEqual({ v0: 0, v1: 0, v2: 0 });
  });

  it("declares a sampler for each buffer and table", () => {
    const graph = compileShaderGraph(stars.ir);
    if ("refused" in graph) throw new Error(graph.refused);
    expect(
      graph.uniforms.filter(({ type }) => type === "sampler2D").map(({ name }) => name),
    ).toEqual(["iScene", "b0", "b1"]);
  });

  it("refuses a graph Desktop refuses, with Desktop's reason", () => {
    expect(compileShaderGraph({ ...sky.ir, fps: 45 })).toEqual({ refused: "fps is 30 or 60" });
    expect(compileShaderGraph({ ...sky.ir, passes: [] })).toEqual({
      refused: "a shader has exactly one picture",
    });
    expect(compileShaderGraph("void main() {}")).toEqual({
      refused: "this is not a well-formed shader",
    });
  });
});
