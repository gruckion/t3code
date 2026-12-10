import { describe, expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";

import { compileShaderGraph } from "./compileShaderGraph";
import beam from "./fixtures/beam.shader.json";
import every from "./fixtures/every.shader.json";
import sky from "./fixtures/sky.shader.json";
import stars from "./fixtures/stars.shader.json";
import trail from "./fixtures/trail.shader.json";
import { ModShader } from "./ModShader";

const FULL_SCREEN =
  "#version 300 es\nvoid main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }";
const EMPTY = "#version 300 es\nvoid main() {}";
// The mains Desktop's engine puts after each pass's source before it links it.
const IMAGE_MAIN = "\nout vec4 outColor; void main() { mainImage(outColor, gl_FragCoord.xy); }";
const PAINT_MAIN =
  "\nin vec4 vA, vB; out vec4 outColor; void main() { mainImage(outColor, vA, vB); }";
const PLACE_MAIN =
  "\nout vec4 KeptAt, vA, vB; out float KeptSize; void main() { gl_PointSize = 1.; vA = vB = vec4(0); mainVertex(KeptAt, vA, vB); KeptSize = gl_PointSize >= 1. ? min(gl_PointSize, 64.) : 1.; }";
const PAINT_VERTEX =
  "#version 300 es\nin vec4 vA0; out vec4 vA, vB; void main() { vA = vB = vA0; gl_Position = vec4(0); }";

function link(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const program = gl.createProgram();
  const logs: string[] = [];
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] satisfies ReadonlyArray<readonly [number, string]>) {
    const shader = gl.createShader(type);
    if (shader === null) throw new Error("no shader");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) !== true)
      logs.push(gl.getShaderInfoLog(shader) ?? "");
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (logs.length === 0 && gl.getProgramParameter(program, gl.LINK_STATUS) !== true) {
    logs.push(gl.getProgramInfoLog(program) ?? "");
  }
  return logs;
}

describe("Desktop's GLSL on this browser's WebGL2", () => {
  it.each([
    { name: "sky", props: sky },
    { name: "beam", props: beam },
    { name: "trail", props: trail },
    { name: "stars", props: stars },
    { name: "every", props: every },
  ])("compiles and links every pass of $name", ({ props }) => {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (gl === null) throw new Error("no WebGL2");
    const graph = compileShaderGraph(props.ir);
    if ("refused" in graph) throw new Error(graph.refused);
    const logs = graph.passes.flatMap((pass) => {
      if ("vertex" in pass) {
        return [
          ...link(gl, pass.vertex + PLACE_MAIN, EMPTY),
          ...(pass.glsl === undefined ? [] : link(gl, PAINT_VERTEX, pass.glsl + PAINT_MAIN)),
        ];
      }
      return "glsl" in pass && pass.glsl !== undefined
        ? link(gl, FULL_SCREEN, pass.glsl + IMAGE_MAIN)
        : [];
    });
    expect(logs).toEqual([]);
  });
});

describe("ModShader", () => {
  it("plays the shader in a worker and fades its canvas in over the Svg", async () => {
    localStorage.removeItem("backdrop-shader-rest-until");
    localStorage.removeItem("backdrop-shader-playing-at");
    await using screen = await render(
      <div style={{ position: "relative", width: 320, height: 200 }}>
        <ModShader
          ir={sky.ir}
          values={sky.values}
          svg={{
            source:
              '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 10"><rect width="16" height="10" fill="#203050"/></svg>',
            alt: "Night sky",
          }}
        />
      </div>,
    );
    await expect.element(screen.getByAltText("Night sky")).toBeVisible();
    await vi.waitFor(
      () => {
        expect(screen.container.querySelector("canvas")?.style.opacity).toBe("1");
      },
      { timeout: 8000, interval: 100 },
    );
  });
});
