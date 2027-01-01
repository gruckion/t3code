// Ported from Claude Desktop 7.37095.0 (desktop-ion/assets/c1da589ce-B2RDbsai.js, formatted): the
// worker that reads a moving Svg's frames on the GPU when the page cannot. It has no imports, so it
// loads as a plain module worker. Re-port, never hand-edit.
const e = /swiftshader|llvmpipe|softpipe|basic render driver|software/i;
function t(t) {
  try {
    let n = t.getExtension("WEBGL_debug_renderer_info"),
      r = t.getParameter(n ? n.UNMASKED_RENDERER_WEBGL : t.RENDERER);
    return typeof r == "string" && e.test(r);
  } catch {
    return !1;
  }
}
const [n, r] = [256, 320],
  i = n * r * 4;
function a(e) {
  let a = new OffscreenCanvas(1, 1),
    o = a.getContext("webgl2", {
      alpha: !1,
      antialias: !1,
      depth: !1,
      failIfMajorPerformanceCaveat: !0,
    });
  if (o === null || t(o))
    throw (o?.getExtension("WEBGL_lose_context")?.loseContext(), Error("no GPU to read"));
  let s = o.createProgram();
  [
    `#version 300 es
void main() { gl_Position = vec4(gl_VertexID % 2 * 4 - 1, gl_VertexID / 2 * 4 - 1, 0, 1); }`,
    `#version 300 es
precision highp float; precision highp int; uniform highp sampler2D scene; uniform vec4 size, reads[15]; out vec4 color;
void main() {
  int pixel = int(gl_FragCoord.y) * int(size.z) + int(gl_FragCoord.x), read = 0;
  while (read < 12 && pixel >= int(reads[read + 2].y)) read += 3;
  vec2 cell = reads[read].xy, box = reads[read].zw, seed = reads[read + 1].xy, how = reads[read + 1].zw;
  int points = int(reads[11].y - reads[11].x) / 2;
  bool isBeside = read == 9 && pixel - int(reads[11].x) >= points;
  pixel -= isBeside ? points : 0;
  pixel -= int(reads[read + 2].x);
  int spot = how.y > 0. ? pixel / 2 : pixel, cols = max(int(reads[read + 2].z), 1);
  vec2 at = vec2(spot % cols, spot / cols);
  uvec2 roll = uvec2(at) * 1664525u + floatBitsToUint(seed);
  for (int turn = 0; turn < 3; turn++) { roll += roll.yx * 1664525u; roll ^= roll >> 16; }
  ivec2 last = (ivec2(size.xy) >> int(how.x)) - 1;
  vec2 into = vec2(roll >> 16) / 65536.;
  ivec2 from = ivec2(read % 12 == 0 ? at * cell : clamp((at + into) * cell - (box - 1.) / 2., vec2(0), max(vec2(last) - box + 1., 0.)));
  vec2 start = read % 12 == 0 ? at * cell : vec2(from), end = start + box;
  vec3 sum = vec3(0), mean = sum, square = sum;
  for (int y = 0; float(from.y + y) < end.y; y++) for (int x = 0; float(from.x + x) < end.x; x++) {
    vec2 part = min(vec2(from + ivec2(x, y)) + 1., end) - max(vec2(from + ivec2(x, y)), start);
    float share = part.x * part.y / (box.x * box.y);
    vec3 seen = texelFetch(scene, min(from + ivec2(x, y), last), int(how.x)).rgb;
    sum += (how.y > 1. ? mix(seen / 12.92, pow((seen + .055) / 1.055, vec3(2.4)), step(.04045, seen)) : seen) * share;
    mean += seen * share; square += seen * seen * share;
  }
  sum = how.y > 1. ? mix(sum * 12.92, 1.055 * pow(sum, vec3(1. / 2.4)) - .055, step(.0031308, sum)) : sum;
  uvec3 fine = uvec3(sum * 65280. + .5), spread = uvec3((square - mean * mean) * 1020. + .5);
  uvec2 both = pixel % 2 > 0 ? uvec2(fine.b, how.y > 1. ? spread.b : spread.r | spread.g << 8) : fine.rg;
  color = how.y > 0. ? vec4(both.x & 255u, both.x >> 8, both.y & 255u, both.y >> 8) / 255. : vec4(sum, 1);
  // After the single pixels, the mean of the nearest to each of the four squares of three that it is the corner of.
  vec3 own = vec3(0), nearest = vec3(9);
  for (int way = 0; isBeside && way < 4; way++) {
    vec3 light = vec3(0);
    for (int each = 0; each < 9; each++) {
      vec2 off = vec2(each % 3, each / 3) * vec2(way % 2 * 2 - 1, way / 2 * 2 - 1) * reads[11].w;
      vec3 seen = texelFetch(scene, clamp(from + ivec2(off), ivec2(0), last), 0).rgb;
      light += mix(seen / 12.92, pow((seen + .055) / 1.055, vec3(2.4)), step(.04045, seen)) / 9.;
      own = each == 0 ? light * 9. : own;
    }
    nearest = dot(abs(light - own), vec3(1)) < dot(abs(nearest - own), vec3(1)) ? light : nearest;
    color.rgb = mix(nearest * 12.92, 1.055 * pow(nearest, vec3(1. / 2.4)) - .055, step(.0031308, nearest));
  }
}`,
  ].forEach((e, t) => {
    let n = o.createShader(t ? o.FRAGMENT_SHADER : o.VERTEX_SHADER);
    o.shaderSource(n, e);
    o.compileShader(n);
    o.attachShader(s, n);
  });
  o.linkProgram(s);
  o.useProgram(s);
  let c = o.createRenderbuffer();
  o.bindRenderbuffer(o.RENDERBUFFER, c);
  o.renderbufferStorage(o.RENDERBUFFER, o.RGBA8, n, r);
  o.bindFramebuffer(o.FRAMEBUFFER, o.createFramebuffer());
  o.framebufferRenderbuffer(o.FRAMEBUFFER, o.COLOR_ATTACHMENT0, o.RENDERBUFFER, c);
  let l = ["size", "reads"].map((e) => o.getUniformLocation(s, e)),
    { TEXTURE_2D: u, PIXEL_PACK_BUFFER: d, RGBA: f, UNSIGNED_BYTE: p } = o,
    m = [],
    h = [],
    [g, _] = [null, ""];
  return (
    a.addEventListener("webglcontextlost", (t) => {
      t.preventDefault();
      h.length = 0;
      e("lost");
    }),
    a.addEventListener("webglcontextrestored", () => e("back")),
    {
      send: (e, t, r) => {
        let { width: a, height: s } = e,
          { level: c, reads: v, bytes: y } = t;
        if (_ !== (_ = `${a} ${s}`)) {
          o.deleteTexture(g);
          o.bindTexture(u, (g = o.createTexture()));
          let e = (e) => ((e - 1) | (2 ** c - 1)) + 1;
          o.texStorage2D(u, c + 1, o.RGBA8, e(a), e(s));
        }
        o.texSubImage2D(u, 0, 0, 0, f, p, e);
        o.generateMipmap(u);
        let b = Math.ceil(y / 4 / n);
        o.uniform4f(l[0], a, s, n, 0);
        o.uniform4fv(l[1], v);
        o.viewport(0, 0, n, b);
        o.drawArrays(o.TRIANGLES, 0, 3);
        let x = m.pop(),
          S = x ?? o.createBuffer();
        o.bindBuffer(d, S);
        if (!x) {
          o.bufferData(d, i, o.STREAM_COPY);
        }
        o.readPixels(0, 0, n, b, f, p, 0);
        let C = o.fenceSync(o.SYNC_GPU_COMMANDS_COMPLETE, 0);
        o.flush();
        if (C && !o.isContextLost()) {
          h.push([t, C, S, r]);
        }
      },
      poll: () => {
        for (; h[0] && o.getSyncParameter(h[0][1], o.SYNC_STATUS) === o.SIGNALED;) {
          let [{ id: t, bytes: n }, r, i, a] = h.shift();
          o.bindBuffer(d, i);
          o.getBufferSubData(d, 0, a, 0, n);
          o.deleteSync(r);
          if (_) {
            m.push(i);
          } else {
            o.deleteBuffer(i);
          }
          if (!o.isContextLost()) {
            e(o.getError() === o.NO_ERROR ? { id: t, read: a } : "broken");
          }
        }
        return h.length > 0;
      },
      free: () => {
        o.deleteTexture(g);
        o.clear(o.COLOR_BUFFER_BIT);
        m.splice(0).forEach((e) => o.deleteBuffer(e));
        _ = "";
      },
      end: () => o.getExtension("WEBGL_lose_context")?.loseContext(),
    }
  );
}
let o = 0,
  s = !1;
const c = a((e) => {
    o--;
    s ||= e === "lost";
    if (typeof e == "object") {
      if (e.id === 0) {
        self.postMessage(e.read[0] === 255 ? "ready" : "broken", []);
      } else {
        self.postMessage(e, [e.read.buffer]);
      }
    } else {
      self.postMessage(e, []);
    }
  }),
  l = new MessageChannel(),
  u = [];
let d = !1;
function f() {
  let e = u.shift();
  if (e === null) c.free();
  else if (s) e?.[0].close();
  else if (e)
    try {
      c.send(...e);
      o++;
    } catch (e) {
      throw (u.splice(0).forEach((e) => e?.[0].close()), e);
    } finally {
      e[0].close();
    }
  return e !== void 0;
}
function p() {
  let e = c.poll();
  return ((o = e ? Math.max(o, 1) : 0), (o < 2 && f()) || e);
}
function m() {
  d = !1;
  d = p();
  if (d) {
    setTimeout(() => l.port2.postMessage(0), 1);
  }
}
l.port1.onmessage = m;
self.onmessage = ({ data: e }) => {
  u.push(e);
  if (d) {
    p();
  } else {
    m();
  }
};
self.onmessageerror = () => self.postMessage("broken", []);
const h = new Uint8ClampedArray(4).fill(255);
c.send(
  new ImageData(h, 1),
  { id: 0, level: 0, reads: [1, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1, 0], bytes: 4 },
  new Uint8ClampedArray(4),
);
m();
