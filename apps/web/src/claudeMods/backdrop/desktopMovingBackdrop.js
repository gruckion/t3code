// Ported from Claude Desktop 7.37095.0 (pretty/c2dc8748c-CkxdV8ee.js): the Svg checks, the frost
// painter and `ut`, which plays a moving Svg only through frames the flash hold admits. Re-port,
// never hand-edit. Changes: shimmed imports (T3 has no app reset, so `a` never fires), the read
// worker loads from its own file, the unused `he` request cut. Types: the .d.ts.
import {
  covers as d,
  isSoftwareGl as p,
  levels as c,
  randomGrid as s,
  setCssText as f,
  smallGrid as u,
  svgDataUrl as l,
  windowOf as r,
} from "./desktopBackdropShared.js";
const e = (error) => error;
const t = { LOCAL_SESSION: "local-session" };
const n = { warn: (_scope, message) => console.warn(message) };
const i = (value) => value;
const a = () => {};
const o = (url) => Promise.resolve(url);
function m(e) {
  let t = e.documentElement;
  t.toggleAttribute(
    "data-engine-backdrop-paused",
    t.hasAttribute("data-sim-native-hole") &&
      e.querySelector("[data-engine-backdrop-on], [data-engine-glass]") !== null,
  );
}
var h =
    /<!--[^]*?(?:-->|$)|<!\[CDATA\[[^]*?(?:\]\]>|$)|<\?[^]*?(?:\?>|$)|<\/([^\s<>]+)[ \t\n\r]*>|<([^\s<>/="'!]+)(?:[ \t\n\r]+[^\s<>/="']+[ \t\n\r]*=[ \t\n\r]*(?:"[^"<]*"|'[^'<]*'))*[ \t\n\r]*(\/?)>|<[a-z]?/gi,
  g =
    /[()[\]{}]|("[^"()[\]{}\\<&\n\r\f]*"|'[^'()[\]{}\\<&\n\r\f]*'|&quot;[^"'*()[\]{}\\<&\n\r\f]*&quot;|\/\*[^*()[\]{}<&]*\*\/)|(&#0*(?:40|91|123)(?!\d)|&#x0*(?:28|5b|7b)(?![\da-f])|&l(?:par|sqb|brack|cub|brace);)|["'\\<]|&(?!(?:amp|gt|lt);)|\/\*/gi,
  _ = /^(?:desc|title|foreignObject)$/i,
  v = /<(?:template|[abisu]|big|code|em|font|nobr|small|strike|strong|tt)\b/gi;
function y(e, t) {
  let n = 0;
  for (; t.test(e);) n++;
  return n;
}
function b(e) {
  let t = (e) => y(e, /<[^/!?]/g),
    n = [],
    [r, i, a] = [y(e, v), 0, 0];
  for (let [o, s, c, l] of e.matchAll(h)) {
    if (s !== void 0 && s !== n.at(-1)) return t(e);
    if (c ? a > 0 : /^<.?$|.</s.test(o)) {
      r += n.length + t(o);
    }
    if (c !== void 0) {
      i = Math.max(i, r + n.push(c));
      a += Number(_.test(c));
    }
    if (l || s !== void 0) {
      a -= Number(_.test(n.pop() ?? ""));
    }
  }
  return Math.min(Math.max(i, r + n.length), t(e));
}
function x(e) {
  let t = [],
    [n, r] = [0, 0];
  for (let [i, a, o] of e.matchAll(g)) {
    if ("([{".includes(i)) {
      t.push(")]}".charAt("([{".indexOf(i)));
    } else {
      if (i === t.at(-1)) {
        t.pop();
      } else {
        if (a === void 0 && !")]}".includes(i)) {
          n += t.splice(0).length + (o === void 0 ? 0 : 1);
        }
      }
    }
    r = Math.max(r, n + t.length);
  }
  return r;
}
function S(e) {
  let t = (t) => y(e, t),
    [n, r] = [b(e), x(e)],
    i = t(/[<:](?:pattern|mask|clipPath|marker)\b/gi),
    a = Math.min(t(/\bid\s*=/gi), t(/[<:](?:use|feImage)\b/gi) + i),
    o = new Set(e.match(/--[^ \t\n\r\f:,()]*/g)).size + t(/\\|&#|attr\(/gi),
    s = [
      ["tag nesting", n, 128],
      ["bracket nesting", r, 128],
      ["paints", i, 256],
      ["links by tag nesting", a * n, 4096],
      ["names by bracket nesting", o * r, 2048],
      ["filter primitives", t(/[<:]fe/gi), 512],
      ["entities", t(/<!ENTITY/g), 0],
    ].find(([, e, t]) => e > t);
  return s && `${s[0]} ${s[1]} > ${s[2]}`;
}
var C = i(new Set());
function w(e) {
  let r = S(e);
  return (
    r === void 0 ||
    (!C.has(r) &&
      C.size < 16 &&
      (C.add(r),
      n.warn(
        t.LOCAL_SESSION,
        `backdrop scene: an Svg is past a limit (${r}), so it is left out or held still. Simplify the Svg.`,
      )),
    !1)
  );
}
var T = "http://www.w3.org/1999/xlink",
  E = "http://www.w3.org/XML/1998/namespace",
  D = "http://www.w3.org/2000/xmlns/",
  O = new Set([null, "http://www.w3.org/2000/svg", T, E]),
  k = new Set(["animate", "animateMotion", "animateTransform", "set"]),
  A = new Set([
    ...k,
    "circle",
    "clipPath",
    "defs",
    "desc",
    "ellipse",
    "feBlend",
    "feColorMatrix",
    "feComponentTransfer",
    "feComposite",
    "feConvolveMatrix",
    "feDisplacementMap",
    "feDropShadow",
    "feFlood",
    "feFuncA",
    "feFuncB",
    "feFuncG",
    "feFuncR",
    "feGaussianBlur",
    "feMerge",
    "feMergeNode",
    "feMorphology",
    "feOffset",
    "feTurbulence",
    "filter",
    "g",
    "line",
    "linearGradient",
    "marker",
    "mask",
    "mpath",
    "path",
    "pattern",
    "polygon",
    "polyline",
    "radialGradient",
    "rect",
    "stop",
    "style",
    "svg",
    "symbol",
    "text",
    "textPath",
    "title",
    "tspan",
    "use",
  ]),
  j = new Set(
    "alpha.color.color-mix.contrast-color.dynamic-range-limit-mix.hsl.hsla.hwb.lab.lch.light-dark.oklab.oklch.palette-mix.rgb.rgba.-webkit-calc.abs.acos.add.anchor.anchor-size.asin.atan.atan2.calc.calc-size.clamp.cos.exp.fit-content.hypot.log.max.min.minmax.mod.pow.progress.rem.repeat.round.sibling-count.sibling-index.sign.sin.sqrt.superellipse.tan.env.if.var.anchored.at-rule.font-format.font-tech.media.named-feature.scroll-state.selector.style.supports.circle.ellipse.inset.path.polygon.ray.rect.shape.xywh.-webkit-gradient.-webkit-linear-gradient.-webkit-radial-gradient.-webkit-repeating-linear-gradient.-webkit-repeating-radial-gradient.color-stop.conic-gradient.from.linear-gradient.radial-gradient.repeating-conic-gradient.repeating-linear-gradient.repeating-radial-gradient.to.matrix.matrix3d.perspective.rotate.rotate3d.rotatex.rotatey.rotatez.scale.scale3d.scalex.scaley.scalez.skew.skewx.skewy.translate.translate3d.translatex.translatey.translatez.accesskey.cubic-bezier.linear.scroll.steps.view.wallclock.blur.brightness.contrast.drop-shadow.grayscale.hue-rotate.invert.opacity.saturate.sepia.annotation.character-variant.counter.counters.ornaments.styleset.stylistic.swash.-webkit-any.active-view-transition-type.cue.dir.has.highlight.host.host-context.is.lang.not.nth-child.nth-last-child.nth-last-of-type.nth-of-type.part.picker.scroll-button.slotted.state.view-transition-group.view-transition-group-children.view-transition-image-pair.view-transition-new.view-transition-old.where".split(
      ".",
    ),
  ),
  M = new Set([
    "-webkit-keyframes",
    "charset",
    "container",
    "counter-style",
    "keyframes",
    "layer",
    "media",
    "page",
    "position-try",
    "property",
    "scope",
    "starting-style",
    "supports",
    "view-transition",
  ]),
  N = new Set(["href", "style"]),
  P = new Set(["height", "width"]),
  ee = /^#[A-Za-z_][\w.:-]*$/,
  F = /url\([ \t\n\r\f]*(["']?)#[A-Za-z_][\w.:-]*\1[ \t\n\r\f]*\)/gi,
  te = /[\s\p{Cc}]/gu,
  I = /([^\s()[\]{}<>;:,.'"`=+*/!@#$%^&|~?]{0,64})\(/g,
  ne = /@([^\s{};("'/]*)/g,
  L = /animation|transition|@keyframes/i,
  R = /prefers-color-scheme/i,
  z = /\(\s*prefers-color-scheme(?:\s*:\s*(?:dark|light))?\s*\)/gi;
function B(e) {
  if (e.includes("\\") || R.test(e.replaceAll(z, ""))) return !1;
  let t = e.replaceAll(te, "").toLowerCase(),
    n = e.replaceAll(F, "").replaceAll(te, "").toLowerCase();
  return t.includes("data:") || n.includes("url(")
    ? !1
    : [...e.matchAll(I)].every(([, e = ""]) => {
        let t = e.toLowerCase();
        return t === "" || t === "url" || j.has(t);
      }) && [...e.matchAll(ne)].every(([, e = ""]) => M.has(e.toLowerCase()));
}
function V(e) {
  let t = e.ownerDocument.documentElement,
    n = e.getAttributeNS(null, "href") ?? e.getAttributeNS(T, "href");
  return n === null ? t.isSameNode(e.parentNode) : n === `#${t.id}`;
}
function H(e) {
  return k.has(e.localName)
    ? (e.getAttributeNS(null, "attributeName") ?? "").trim().toLowerCase().replace(/^.*:/s, "")
    : "";
}
function U(e) {
  let t = H(e);
  return (
    e.namespaceURI !== "http://www.w3.org/2000/svg" ||
    e.localName === "metadata" ||
    t === "media" ||
    (P.has(t) && V(e))
  );
}
function W({ namespaceURI: e, value: t }) {
  return e === D ? t !== "http://www.w3.org/2000/svg" && t !== T : !O.has(e);
}
function re(e) {
  let { namespaceURI: t, localName: n, value: r } = e;
  return (
    t === null
      ? !/^on/i.test(n)
      : t === T
        ? n === "href"
        : t === E
          ? n === "space" || n === "lang"
          : t === D && (r === "http://www.w3.org/2000/svg" || r === T)
  )
    ? n.toLowerCase() === "href" && t !== D
      ? ee.test(r)
      : t === D || B(r)
    : !1;
}
function ie(e) {
  return U(e) || !A.has(e.localName) || N.has(H(e)) || !Array.from(e.attributes).every(re)
    ? !1
    : e.localName !== "style" || (e.childElementCount === 0 && B(e.textContent ?? ""));
}
function G(e) {
  return (
    k.has(e.localName) ||
    (e.localName === "style" && L.test(e.textContent ?? "")) ||
    L.test(e.getAttribute("style") ?? "")
  );
}
function ae(e) {
  let t;
  try {
    t = new DOMParser().parseFromString(e, "image/svg+xml");
  } catch {
    return null;
  }
  let n = t.documentElement;
  return Array.from(t.childNodes).every((e) => e === n || e instanceof Comment) &&
    n.localName === "svg" &&
    n.namespaceURI === "http://www.w3.org/2000/svg"
    ? n
    : null;
}
function oe(e) {
  let t = e.ownerDocument.createTreeWalker(e, NodeFilter.SHOW_ALL),
    n = [e];
  for (let e = t.nextNode(); e !== null; e = t.nextNode()) n.push(e);
  return n;
}
function se(e) {
  for (let t of oe(e))
    if (t instanceof Comment) t.remove();
    else if (t instanceof Element) {
      if (U(t)) {
        t.remove();
      }
      for (let e of Array.from(t.attributes).filter(W)) t.removeAttributeNode(e);
    }
  return new XMLSerializer().serializeToString(e);
}
function ce(e) {
  let t = w(e) ? ae(e) : null,
    n = t === null ? "" : se(t),
    r = t === null ? null : ae(n);
  if (r === null) return null;
  let i = oe(r);
  return i.every((e) => (e instanceof Element ? ie(e) : e instanceof Text))
    ? { markup: n, isMoving: i.filter((e) => e instanceof Element).some(G) }
    : null;
}
var K = String.raw`(?:\s|&#x?[\da-f]+;)*`,
  le = RegExp(`\\(${K}prefers-color-scheme${K}:${K}(dark|light)${K}\\)`, "gi"),
  q = "(prefers-color-scheme)",
  ue = `(${q} and (not ${q}))`;
function de(e, t) {
  let n = new DOMParser().parseFromString(e, "image/svg+xml"),
    r = n.documentElement;
  for (let e of r.querySelectorAll("style"))
    e.textContent = `@layer{*{color-scheme:${t}!important}}${e.textContent}`;
  let i = n.createElementNS("http://www.w3.org/2000/svg", "g"),
    a =
      r.querySelector(
        'style:not([media],[type]),style:not([media])[type=""],style:not([media])[type="text/css"]',
      ) === null
        ? r
        : null;
  for (let e of n.querySelectorAll(":root,[style]")) {
    let n = e.getAttribute("style") ?? "";
    if ((f(i, n), e.isSameNode(a) || i.style.getPropertyValue("color-scheme") !== "")) {
      f(e, n);
      e.style.removeProperty("color-scheme");
      let r = e.style.getPropertyValue("color-scheme") !== "";
      e.style.setProperty(r ? "--stand-in-color-scheme" : "color-scheme", t, "important");
    }
  }
  return new XMLSerializer()
    .serializeToString(r)
    .replaceAll(le, (e, n) => (n.toLowerCase() === t ? q : ue))
    .replaceAll(`--stand-in-color-scheme: ${t} !`, `color-scheme: ${t} !`);
}
function fe(e) {
  let t = "children" in e ? e.children : void 0,
    n = t?.length === 1 ? t[0] : void 0;
  return typeof n == "string" ? void 0 : n;
}
function pe(e) {
  let t = fe(e);
  return e.type === "Box"
    ? t === void 0
      ? null
      : pe(t)
    : e.type === "fragment" && e.shader !== void 0 && t?.type === "Svg"
      ? { shader: e.shader, svg: t }
      : null;
}
function me(e) {
  if (e.type !== "Box") return pe(e)?.svg ?? e;
  let t = e.children?.map((e) => (typeof e == "string" ? e : me(e)));
  return t?.some((t, n) => t !== e.children?.[n]) ? { ...e, children: t } : e;
}
var J = new WeakMap();
function ge(e, t) {
  let n = J.get(e) ?? new Map();
  return (
    J.set(e, n),
    n.set(t, (n.get(t) ?? 0) + 1),
    e.setAttribute(t, ""),
    m(e.ownerDocument),
    () => {
      let r = (n.get(t) ?? 1) - 1;
      return (n.set(t, r), r > 0 ? !1 : (e.removeAttribute(t), m(e.ownerDocument), !0));
    }
  );
}
var _e = "data-engine-frost-covered",
  ve = 0.5,
  ye = [1, 0.72, 0.28, 0];
function be(e) {
  return e.shadowRoot ?? e.attachShadow({ mode: "open" });
}
function xe(e, t) {
  let n = t.ownerDocument.createElement("canvas"),
    i = t.ownerDocument.createElement("canvas");
  n.setAttribute("part", "frost");
  i.setAttribute("part", "frost");
  let a = t.ownerDocument.createElement("canvas");
  a.style.cssText = "position:absolute;max-width:none;height:24px";
  let o = null;
  function s() {
    n.remove();
    i.remove();
    a.remove();
    o?.removeAttribute(_e);
    o = null;
  }
  function c(c) {
    let l = e.querySelector(
        ":is(.dframe-pane-primary, [data-popout-ground]) .engine-veil-host [data-docked-column-backing]",
      ),
      u = l?.nextElementSibling,
      d = u?.closest(".engine-veil-host"),
      f = u?.closest(".epitaxy-chat-panel")?.querySelector("[data-code-composer-column]");
    if (!l || !u?.hasAttribute("data-docked-column-edge") || !d || !f || u.closest(".is-moving")) {
      s();
      return;
    }
    if (n.parentNode !== be(u) || i.parentNode !== be(l)) {
      s();
      be(u).append(n);
      be(l).append(i);
      t.after(a);
      o = u.closest("[data-autoscroll-container]");
      o?.setAttribute(_e, "");
    }
    let p = r(d).getComputedStyle(d, "::before"),
      m = p.backgroundColor,
      h = parseFloat(p.getPropertyValue("--engine-glass-blur")),
      g = Math.max(6, h || 0) * ve,
      [_, v, y, ...b] = [t, l, f, n, i].map((e) => e.getBoundingClientRect()),
      x = Math.max(y.left - 24, v.left),
      S = Math.min(y.right + 24, v.right) - x,
      C = { top: v.bottom, height: 24 };
    a.style.top = `${C.top - _.top}px`;
    [n, i, a].forEach((e, t) => {
      let { top: r, height: i } = b.at(t) ?? C;
      e.style.left = `${x - (e === a ? _ : v).left}px`;
      e.style.width = `${S}px`;
      e.width = Math.ceil(S * ve);
      e.height = Math.ceil(i * ve);
      let o = e.getContext("2d");
      if (!(o === null || S <= 0 || i <= 0)) {
        o.scale(e.width / S, e.height / i);
        o.translate(-x, -r);
        for (let e of ["none", `blur(${g}px)`]) {
          o.filter = e;
          o.drawImage(c, _.x, _.y, _.width, _.height);
        }
        o.filter = "none";
        o.fillStyle = e === a ? "transparent" : m;
        o.fillRect(x, r, S, i);
        o.globalCompositeOperation = "destination-out";
        for (let t of [
          o.createLinearGradient(y.left - 24, 0, y.left, 0),
          o.createLinearGradient(y.right + 24, 0, y.right, 0),
          o.createLinearGradient(0, r, 0, r + 24),
        ].slice(0, e === n ? 3 : 2)) {
          ye.forEach((e, n) => {
            t.addColorStop(n / 3, `rgb(0 0 0 / ${e})`);
          });
          o.fillStyle = t;
          o.fillRect(x, r, S, i);
        }
      }
    });
  }
  return { paint: c, close: s };
}
var Se = { sidebar: 56, rail: 56, strip: 56, title: 12 };
function Ce(e, t) {
  let n = t.ownerDocument,
    r = Object.entries(Se).map(([e, t]) => {
      let r = n.createElement("div");
      r.dataset.engineFrostPane = e;
      r.style.setProperty("position-anchor", `--engine-frost-${e}`);
      let i = r.appendChild(n.createElement("canvas"));
      return (
        (i.width = 128),
        (i.height = 0),
        { box: r, canvas: i, blur: t, ink: i.getContext("2d", { alpha: !1 }) }
      );
    });
  t.after(...r.map(({ box: e }) => e));
  let i = xe(e, t),
    a = t.closest("[data-engine-backdrop]"),
    o;
  return {
    paint: (t, n, s) => {
      for (let { canvas: e, blur: i, ink: a } of r) {
        let r = Math.ceil((e.width * s) / n);
        if (a) {
          if (e.height !== r) {
            e.height = r;
            a.imageSmoothingQuality = "medium";
            a.drawImage(t, 0, 0, e.width, r);
          }
          a.filter = `blur(${(i * e.width) / n}px)`;
          a.drawImage(t, 0, 0, e.width, r);
        }
      }
      o ??= ge(e, "data-engine-frost");
      a?.toggleAttribute("data-engine-frost-layer", !0);
      i.paint(t);
    },
    close: () => {
      o?.();
      o = void 0;
      a?.removeAttribute("data-engine-frost-layer");
      i.close();
      r.forEach(({ box: e }) => e.remove());
    },
  };
}
var we = "perspective:1px;";
function Te(e, t, n) {
  let r = new DOMParser().parseFromString(e, "image/svg+xml"),
    i = r.documentElement;
  i.setAttribute("width", String(t));
  i.setAttribute("height", String(n));
  for (let e of i.querySelectorAll("style"))
    e.textContent = `@layer{:root{width:${t}px!important;height:${n}px!important}}${e.textContent}`;
  let a = i.getAttribute("style") ?? "",
    o = r.createElementNS("http://www.w3.org/2000/svg", "svg");
  f(o, a);
  if (o.style.width + o.style.height !== "") {
    f(i, a);
    i.style.setProperty("width", `${t}px`, "important");
    i.style.setProperty("height", `${n}px`, "important");
  }
  let s = i.hasAttribute("style");
  if (!s) {
    f(i, we);
  }
  let c = new XMLSerializer().serializeToString(i);
  return s ? c.replace(' style="', `$&${we}`) : c;
}
var Ee = new URL("./desktopBackdropRead.worker.js", import.meta.url).href,
  [Y, De] = [256, 320],
  Oe = Y * De * 4;
function ke(t) {
  let n = new OffscreenCanvas(1, 1),
    r = n.getContext("webgl2", {
      alpha: !1,
      antialias: !1,
      depth: !1,
      failIfMajorPerformanceCaveat: !0,
    });
  if (r === null || p(r))
    throw (
      r?.getExtension("WEBGL_lose_context")?.loseContext(),
      e(Error("no GPU to read"), "no GPU to read", "literal")
    );
  let i = r.createProgram();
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
    let n = r.createShader(t ? r.FRAGMENT_SHADER : r.VERTEX_SHADER);
    r.shaderSource(n, e);
    r.compileShader(n);
    r.attachShader(i, n);
  });
  r.linkProgram(i);
  r.useProgram(i);
  let a = r.createRenderbuffer();
  r.bindRenderbuffer(r.RENDERBUFFER, a);
  r.renderbufferStorage(r.RENDERBUFFER, r.RGBA8, Y, De);
  r.bindFramebuffer(r.FRAMEBUFFER, r.createFramebuffer());
  r.framebufferRenderbuffer(r.FRAMEBUFFER, r.COLOR_ATTACHMENT0, r.RENDERBUFFER, a);
  let o = ["size", "reads"].map((e) => r.getUniformLocation(i, e)),
    { TEXTURE_2D: s, PIXEL_PACK_BUFFER: c, RGBA: l, UNSIGNED_BYTE: u } = r,
    d = [],
    f = [],
    [m, h] = [null, ""];
  return (
    n.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      f.length = 0;
      t("lost");
    }),
    n.addEventListener("webglcontextrestored", () => t("back")),
    {
      send: (e, t, n) => {
        let { width: i, height: a } = e,
          { level: p, reads: g, bytes: _ } = t;
        if (h !== (h = `${i} ${a}`)) {
          r.deleteTexture(m);
          r.bindTexture(s, (m = r.createTexture()));
          let e = (e) => ((e - 1) | (2 ** p - 1)) + 1;
          r.texStorage2D(s, p + 1, r.RGBA8, e(i), e(a));
        }
        r.texSubImage2D(s, 0, 0, 0, l, u, e);
        r.generateMipmap(s);
        let v = Math.ceil(_ / 4 / Y);
        r.uniform4f(o[0], i, a, Y, 0);
        r.uniform4fv(o[1], g);
        r.viewport(0, 0, Y, v);
        r.drawArrays(r.TRIANGLES, 0, 3);
        let y = d.pop(),
          b = y ?? r.createBuffer();
        r.bindBuffer(c, b);
        if (!y) {
          r.bufferData(c, Oe, r.STREAM_COPY);
        }
        r.readPixels(0, 0, Y, v, l, u, 0);
        let x = r.fenceSync(r.SYNC_GPU_COMMANDS_COMPLETE, 0);
        r.flush();
        if (x && !r.isContextLost()) {
          f.push([t, x, b, n]);
        }
      },
      poll: () => {
        for (; f[0] && r.getSyncParameter(f[0][1], r.SYNC_STATUS) === r.SIGNALED;) {
          let [{ id: e, bytes: n }, i, a, o] = f.shift();
          r.bindBuffer(c, a);
          r.getBufferSubData(c, 0, o, 0, n);
          r.deleteSync(i);
          if (h) {
            d.push(a);
          } else {
            r.deleteBuffer(a);
          }
          if (!r.isContextLost()) {
            t(r.getError() === r.NO_ERROR ? { id: e, read: o } : "broken");
          }
        }
        return f.length > 0;
      },
      free: () => {
        r.deleteTexture(m);
        r.clear(r.COLOR_BUFFER_BIT);
        d.splice(0).forEach((e) => r.deleteBuffer(e));
        h = "";
      },
      end: () => r.getExtension("WEBGL_lose_context")?.loseContext(),
    }
  );
}
var Ae = !1;
function je(e) {
  let t = [],
    n = (n) => {
      if (!l) {
        e(n);
        if (typeof n == "object" && !c) {
          t.push(n.read);
        }
      }
    },
    r = ke((e) => r && n(e)),
    i,
    a,
    [s, c, l] = [!1, !1, !1],
    u = (e) => {
      s = !1;
      Ae ||= i !== void 0 && e !== "lost" && !l;
      i?.terminate();
      if (e instanceof Event) {
        e.preventDefault();
      }
      if (r === null) {
        n("lost");
        n("back");
      }
    };
  return (
    o(Ee)
      .then((e) => {
        if (!l && !Ae) {
          i = new Worker(e, { type: "module", name: "backdrop-read" });
          i.onerror = u;
          i.addEventListener("messageerror", u);
          i.onmessage = ({ data: e }) => {
            if (e === "ready") {
              s = !0;
            } else {
              if (r === null && e !== "broken") {
                n(e);
              } else {
                u(e);
              }
            }
          };
        }
      })
      .catch(u),
    {
      room: () => (r ? 1 : 3),
      send: (e, n) => {
        if (s && !r?.poll()) {
          r?.free();
          r?.end();
          r = null;
        }
        c = !1;
        let o = t.pop() ?? new Uint8ClampedArray(Oe);
        if (r) {
          r.send(e, n, o);
        } else {
          a = Promise.all([createImageBitmap(e), a])
            .then(([e]) => {
              try {
                i.postMessage([e, n, o], [e, o.buffer]);
              } finally {
                e.close();
              }
            })
            .catch(u);
        }
      },
      poll: () => r?.poll() ?? !1,
      free: () => {
        [t.length, c] = [0, !0];
        r?.free();
        a?.then(() => i.postMessage(null, []));
      },
      end: () => {
        l = !0;
        r?.end();
        i?.terminate();
      },
    }
  );
}
var Me = { alpha: !1, willReadFrequently: !1 },
  Ne = 2e3,
  X = 0,
  Z = 1e3 / 60,
  Pe = [256, 160],
  Fe = 0,
  Ie = s();
function Le(e, t) {
  let [n, r] = [96, 60],
    i = Math.max(e / n, t / r),
    a = { width: e / i, height: t / i, cols: n, rows: r },
    [o, s] = Pe,
    c = { width: o, height: s, cols: o, rows: s };
  return [u, Ie, { ...Ie, ...a }, { ...u, ...c }];
}
function Re(e) {
  let t = new ImageData(64, 40);
  for (let n = 0; n < t.data.length; n++) t.data[n] = n % 4 == 3 ? 255 : e[n * 2 + 1];
  return t;
}
function ze(e) {
  let t = e.createElement("canvas");
  return (
    (t.className = "absolute inset-0 max-w-none"),
    { canvas: t, shows: t.getContext("2d", { ...Me }) }
  );
}
function Be(e) {
  let t = new Map(),
    n = je((e) => {
      if (typeof e == "object") {
        let n = t.get(e.id);
        if (n) {
          [n.cameAt, a.hasRead] = [n.clock.now(), !0];
          n.draws = n.ends.slice(1).map((t, r) => e.read.slice(n.ends[r], t));
        }
        t.delete(e.id);
      } else {
        if (e === "broken") {
          a.isBroken = !0;
        } else {
          [a.wasLost, a.isOut] = [!0, e === "lost"];
          a.end?.(!1);
        }
      }
    }),
    r = [0, 1, 2].map(() => new OffscreenCanvas(1, 1).getContext("2d", Me)),
    i = new OffscreenCanvas(128, 80).getContext("2d", {
      willReadFrequently: !0,
    }),
    a = {
      image: e,
      ...ze(e.ownerDocument),
      sheets: r,
      small: i,
      port: n,
      waits: t,
      hasRead: !1,
      wasLost: !1,
      isOut: !1,
      isBroken: !1,
      account: X,
      end: void 0,
    };
  return ([a.shows, ...r].forEach((e) => He(e.canvas, a)), a);
}
var Ve = new WeakMap();
function He(e, t) {
  let n = () => Ve.get(e);
  if (!n()) {
    e.addEventListener("contextlost", () => (n().wasLost = !0));
    e.addEventListener("contextrestored", () => n().end?.(!1));
  }
  Ve.set(e, t);
}
var Q;
a(() => {
  X++;
  Q?.end?.();
});
function Ue(e, t) {
  let { canvas: n, port: r, sheets: i, small: a } = e,
    o = (e.end = () => {
      Q = Q === e ? void 0 : Q;
      r.end();
      [n, ...i.map((e) => e.canvas)].forEach((e) => (e.width = 1));
    });
  if (t && e.account === X) {
    Q?.end?.();
    Q = Object.assign(e, { image: null });
    n.remove();
    a.reset();
    r.free();
    [e.shows, ...i].forEach((e) => e.reset());
    setTimeout(() => e.end === o && o(), Ne);
  } else {
    o();
  }
}
function We(e) {
  let t = Q;
  return t?.canvas.ownerDocument !== e.ownerDocument || t.wasLost || t.isBroken || Ke(t)
    ? Be(e)
    : ((Q = void 0), Object.assign(t, { image: e, end: void 0 }));
}
function Ge(e) {
  return e.account === X && !e.wasLost && !e.shows.isContextLost();
}
function Ke(e) {
  return e.isOut || [e.shows, ...e.sheets].some((e) => e.isContextLost());
}
function qe() {
  let t = null,
    n = null,
    i,
    a = 0,
    o = [],
    c,
    l = X,
    [d, f] = [!1, 0],
    p = !1,
    m = 3,
    h,
    g = "",
    _ = 0,
    [v, y, b, x] = ["", 0, 0, 1 / 0],
    S = [],
    C = S,
    w = s(),
    T = new Uint32Array(2560).map((e, t) => {
      let n = (((t % 64) + 0.5) * w.width) / 64 + w.left;
      return ((((((t / 64) | 0) + 0.5) * w.height) / 40 + w.top) | 0) * w.cols + (n | 0);
    });
  function E() {
    if (c) {
      c.canvas.remove();
      [c, C, h, v] = [void 0, [], void 0, ""];
    }
  }
  function D() {
    let e = +(h === void 0 && v !== "");
    return o.splice(e)[0]?.at ?? 1 / 0;
  }
  return {
    open: (e) => {
      t ??= We(e);
      if (c?.account === X && (Ge(c) || !e.parentElement?.style.opacity)) {
        t.wasLost ||= c.wasLost;
        [t.canvas, t.shows, c] = [c.canvas, c.shows, void 0];
        He(t.canvas, t);
      }
      E();
      if (n) {
        Ue(n, !1);
      }
      n = null;
    },
    draw: (e, n, [i, a, s], c, l) => {
      let p = `width:${i / s}px;height:${a / s}px;--scale:${s}`;
      f = Math.min(c - b || f, Z);
      let h = o.at(-1);
      b = c;
      x = o[0]?.draws ? Math.min(x, c) : 1 / 0;
      let g = c - x > 500;
      x = g ? 1 / 0 : x;
      let _ = d || p !== o[0]?.as;
      if (
        t === null ||
        o.length >= (_ ? 1 : t.port.room()) ||
        (m < 3 && o.length > 1) ||
        t.waits.size > t.port.room() ||
        g ||
        (h && h.clock.now() - h.sentAt < (f * 3) / 4) ||
        c < y - Z / 4 ||
        i * a === 0
      )
        return !1;
      let { image: v, sheets: S } = t,
        C = r(v).performance,
        E = C.now(),
        D = S.find((e) => o.every((t) => t.sheet !== e));
      S.push(...S.splice(S.indexOf(D), 1));
      let { canvas: O } = D,
        k = i / v.naturalWidth,
        A = Math.min(i / 64, a / 40),
        j = Math.max(0, Math.floor(Math.log2(A / 4)));
      y = Math.max(y + Z, c + Z / 2);
      if (O.width !== i || O.height !== a) {
        [O.width, O.height] = [i, a];
      }
      D.setTransform(k, 0, 0, a / v.naturalHeight, 0, 0);
      D.fillStyle = n;
      D.fillRect(0, 0, v.naturalWidth, v.naturalHeight);
      D.drawImage(v, 0, 0);
      D.save();
      D.resetTransform();
      D.beginPath();
      D.rect(0, 0, 1, 1);
      D.clip();
      D.filter = "opacity(1)";
      D.globalCompositeOperation = "destination-over";
      D.fill();
      D.restore();
      let M = [0],
        N = [];
      e.forEach((e, t) => {
        let n = t % 3 == 0,
          r = t === 2 ? 1 : Math.round(4 * s) || 1,
          o = n ? Math.max(0, j - (t ? 2 : 0)) : 0,
          c = [i / e.width, a / e.height].map((e) => e / 2 ** o),
          l = n ? c : [r, r],
          u = [e.left, e.top];
        for (let n of [[1], [2, 1], [0], [0]][t]) {
          let r = M.at(-1) / 4,
            i = r + e.cols * Math.ceil(e.height) * (n ? 2 : 1);
          N.push(...c, ...l, ...u, o, n);
          let a = t === 2 ? i * 2 - r : i;
          N.push(r, a, e.cols, s);
          M.push(a * 4);
        }
      });
      let P = {
        sheet: D,
        at: c,
        clock: C,
        sentAt: E,
        as: p,
        ground: n,
        ends: M,
        smalls: [],
      };
      if (
        (o.push(P),
        t.waits.set(++Fe, P),
        t.port.send(O, { id: Fe, level: j, reads: N, bytes: M.at(-1) }),
        l)
      ) {
        let { small: e } = t,
          [r, i] = [u, w].map(
            (t) => (
              (e.fillStyle = n),
              e.fillRect(0, 0, t.cols, t.rows),
              e.setTransform(
                t.width / v.naturalWidth,
                0,
                0,
                t.height / v.naturalHeight,
                t.left,
                t.top,
              ),
              e.drawImage(v, 0, 0),
              e.resetTransform(),
              e.getImageData(0, 0, t.cols, t.rows).data
            ),
          ),
          a = new Uint32Array(i.buffer),
          o = T.map((e) => a[e]);
        P.smalls = [r, new Uint8ClampedArray(o.buffer)];
      }
      return !0;
    },
    take: () => {
      if (!t || t.wasLost || Ke(t)) throw e(Error("lost the GPU"), "lost the GPU", "literal");
      if ((l !== (l = X) && D(), t.port.poll(), t.isBroken))
        throw e(Error("can't be read"), "can't be read", "literal");
      let n = o[0]?.draws;
      if (p || !n) return null;
      let [{ at: r, sentAt: i, cameAt: a, smalls: s }] = o,
        c = (b - r) / Z;
      return (
        ([p, d] = [!0, c > 7.5]),
        (m = d ? 0 : c > 4.5 ? m + 1 : 3),
        (S = n),
        s.forEach((e, t) => (n[5 + t] = e)),
        [n, r, i, a]
      );
    },
    isSingle: () => t?.port.room() === 1,
    isCrowded: () => o.length >= (d ? 1 : t.port.room()) || (m < 3 && o.length > 1),
    isCut: () => v !== (o[0]?.as ?? v),
    show: (e) => {
      let [n] = o;
      if (t === null || !(p || (n && !v && e?.()))) return;
      let { image: r, canvas: i, shows: a } = t,
        { width: s, height: c } = n.sheet.canvas,
        l = h === void 0 && v !== "";
      if (p) {
        [p, h, C] = [!1, o.shift().at, S];
      }
      if (!l) {
        g = n.ground;
        if (v !== n.as) {
          [i.width, i.height] = [s, c];
          i.style.cssText = v = n.as;
          _ = 0;
        }
        a.drawImage(n.sheet.canvas, 0, 0);
        if (!i.isConnected) {
          r.before(i);
        }
      }
    },
    seat: ([e, n, r]) => {
      let { canvas: i } = t ?? {};
      if (i && r !== _ && Math.hypot(i.width - e, i.height - n) < 3) {
        _ = r;
        i.style.width = `${i.width / r}px`;
        i.style.height = `${i.height / r}px`;
      }
    },
    drop: D,
    discard: () => {
      o.splice(0, +p);
      [p, h] = [!1, h ?? NaN];
    },
    cover: (e, n = g) => {
      let r = (_ || e) === e && (c ?? t);
      if (C[0] && v.endsWith(`:${e}`) && r && Ge(r)) {
        if (n === g) return C;
        c = r;
      }
      E();
    },
    shownAt: () => h,
    copy: () => (C[4]?.length ? new ImageData(C[4], Pe[0]) : C[0] && C !== S ? Re(C[0]) : null),
    close: ({ leave: e, charge: r }, s, l) => {
      if (((i = s), c)) {
        let { canvas: t } = c;
        if (!s && t.parentElement?.clientWidth === 0) return !1;
        c = void 0;
        queueMicrotask(() => e(() => t.remove(), "covered"));
      }
      if (t !== null) {
        let u = t,
          { canvas: d } = u;
        n = u.wasLost || Ke(u) ? u : null;
        let [f] = u.waits.values(),
          m = b - f?.at > Z * 15,
          h = !n && !u.isBroken && !m && u.hasRead;
        if (!s && !n && C[0] && u.image.isConnected && d.parentElement?.clientWidth === 0)
          return (
            (c = { ...u }),
            He(d, c),
            Object.assign(u, ze(d.ownerDocument)),
            He(u.canvas, u),
            Ue(u, h),
            ([t, o, p, y] = [null, [], !1, 0]),
            l?.(),
            !1
          );
        if (n && C[0]) {
          d = u.canvas.cloneNode();
          [d.width, d.height] = [64, 40];
          d.getContext("2d", { willReadFrequently: !0 })?.putImageData(Re(C[0]), 0, 0);
          u.canvas.replaceWith(d);
        }
        if (n && d.isConnected) {
          r();
          if (!C[0]) {
            r();
            d.remove();
          }
        }
        let g = (e = h) => {
          if (!Ke(u)) {
            if (!u.canvas.isConnected && u.end === g) {
              Ue(u, e && !u.wasLost);
            }
            if (n === u) {
              n = null;
              i?.();
            }
          }
        };
        u.end = g;
        setTimeout(() => {
          if (u.end === g && n !== u) {
            u.isBroken = !0;
            u.port.end();
          }
        }, Ne);
        a++;
        let _ = () => (a--, l?.());
        if (n === null) {
          g();
        }
        queueMicrotask(() => {
          if (d.isConnected) {
            e(() => {
              d.remove();
              _();
              queueMicrotask(g);
            }, "covered");
          } else {
            _();
          }
          g();
        });
      } else {
        if (a === 0) {
          l?.();
        }
      }
      return (
        n && !s && Ue(n, !1),
        ([t, o, C] = [null, [], []]),
        ([p, h, v, y] = [!1, void 0, "", 0]),
        n !== null
      );
    },
  };
}
var Je = 1e3 / 60 / 3,
  Ye = 3e3,
  [Xe, Ze, Qe] = [150, 2e3, 3e4],
  [$e, et] = [4e3, 250],
  tt = new WeakMap(),
  nt = /(?:color|rgba?)\([^()]*\)/g,
  rt = new WeakMap(),
  it = new WeakMap(),
  at = new WeakMap(),
  ot = new WeakSet(),
  st = Math.ceil(c.length / 4 / 64);
function ct(e, t) {
  let n = e.createImageData(64, st);
  return (
    n.data.set(c),
    e.putImageData(n, 0, 0),
    (e.fillStyle = t),
    e.fillRect(0, 0, 64, st),
    e.getImageData(0, 0, 64, st).data
  );
}
function lt(e, t) {
  let [n, r] = [64, 40],
    i = performance.now();
  return (
    t.scale(n / e.naturalWidth, r / e.naturalHeight),
    t.drawImage(e, 0, 0),
    t.resetTransform(),
    t.getImageData(0, 0, n, r),
    performance.now() - i
  );
}
function ut(t) {
  let { image: n, box: i, markup: a, frost: o, screen: s, hold: c } = t,
    { onPlaying: u, onGoStill: f } = t,
    p = r(n),
    m = n.ownerDocument,
    h = p.getComputedStyle(n),
    g = m.createElement("canvas").getContext("2d", { willReadFrequently: !0 }),
    _,
    [v, y, b] = [!1, !1, !1],
    x = null,
    S,
    C = null,
    w = NaN,
    T = 0,
    E = 0,
    [D, O, k] = [NaN, 0, 0],
    A = !1,
    j = -1 / 0,
    M = new Map(),
    [N, P] = [-1 / 0, -1 / 0],
    [ee, F] = it.get(s) ?? ["", 0],
    te = NaN,
    I,
    ne = 0,
    L = !1,
    R = 0,
    [z, B, V, H] = [NaN, 0, 0, 0],
    U = 0,
    W = 0;
  function re() {
    if (x !== null) {
      p.cancelAnimationFrame(x);
      x = null;
    }
    p.clearTimeout(S);
  }
  function ie() {
    if (C !== null) {
      p.clearTimeout(C);
      C = null;
    }
  }
  function G() {
    [v, b] = [!0, !1];
    re();
    ie();
    n.removeAttribute("src");
    let e = s.close(c, oe, o?.close);
    if (e) {
      o?.close();
      I ??= p.setTimeout(oe, Qe);
    }
    f(e || I !== void 0);
  }
  function ae(e) {
    I = p.setTimeout(oe, e - p.performance.now());
    G();
  }
  function oe() {
    p.clearTimeout(I);
    [I, F] = [void 0, 0];
    c.leave(() => {
      if (!y) {
        v = !1;
        J();
        K();
      }
    });
  }
  function se() {
    return i.clientWidth !== U || i.clientHeight !== W;
  }
  function K() {
    if (
      x === null &&
      n.hasAttribute("src") &&
      !v &&
      U > 0 &&
      i.clientWidth > 0 &&
      m.visibilityState === "visible"
    ) {
      let e = p.performance.now() - Je * 3;
      x = p.requestAnimationFrame((t) => {
        pe(Math.min(Math.max(t, e), p.performance.now()));
      });
    }
  }
  function le(e = U, t = W) {
    let n = h.backgroundImage,
      r = h.getPropertyValue("--engine-glass-blur"),
      i = n + r + h.backgroundColor,
      [a, o] = rt.get(c) ?? [];
    if (a === i && o?.width === e && o.height === t) return o;
    let s = {
      width: e,
      height: t,
      veils: o && a === i ? o.veils : (n.match(nt) ?? []).map((e) => ct(g, e)),
      blur: Math.max(parseFloat(r) || 0, 6),
      ground: ct(g, h.backgroundColor),
      isFlat: !(parseFloat(r) >= 1),
      grids: Le(e, t),
    };
    return (rt.set(c, [i, s]), s);
  }
  function q() {
    let { left: e, top: t, right: r, bottom: a } = n.getBoundingClientRect(),
      o = (e, t) => Math.round(t * p.devicePixelRatio) - Math.round(e * p.devicePixelRatio),
      s = p.devicePixelRatio * (i.currentCSSZoom ?? 1);
    return [o(e, r), o(t, a), s];
  }
  function ue(e, t) {
    if ((Number.isNaN(w) && (w = e), (T += t), E++, e - w < Ye)) return L;
    let n = T / E;
    return ((w = NaN), (T = 0), (E = 0), n > Je);
  }
  function de(e) {
    if (((z ||= B = e + 100), e < B)) return !1;
    B = p.performance.now() + 200 * Math.random();
    let [t, r] = [lt(n, g), lt(n, g)],
      i = Math.min(t, r);
    V = i + r;
    let a = Math.min(i * 2, t + r / 3),
      o = Math.max(a, t / 3);
    if (((H += o > 6 ? 1 : -2), e - z < Ye || Math.abs(H) < 3)) return !1;
    let s = H > 0;
    return (([z, H] = [e, 0]), s);
  }
  function fe(e, t) {
    if (((D ||= e + Ze), e < D)) return (A = !1);
    if (((k += +(e - t > Xe + 1)), (++O < 4 && k < O) || e - D < Ze)) return !1;
    let n = A;
    return ((A = k > O / 2), ([D, O, k] = [e, 0, 0]), n && A);
  }
  function pe(e) {
    x = null;
    p.clearTimeout(S);
    let t = q();
    he(e);
    s.seat(t);
    K();
  }
  function me(e, n, r, ...i) {
    return (
      c.admits(n, e, s.isCut(), r, ...i)
        ? (s.show(), at.set(s, e), b || ((b = !0), u()))
        : s.discard(),
      c.isOver(n, e, r, a, t.asked)
    );
  }
  function he(e, t = !1) {
    let r = se(),
      a = p.performance.now(),
      l = ot.delete(s);
    try {
      if (!n.complete) return;
      let u = s.shownAt() === void 0,
        [d, f] = [le(), h.backgroundColor],
        m = d.veils.length > 0;
      if (ee !== (ee = [d.width, d.height, f, m].join())) {
        c.skips(s.drop());
      }
      let g = t && !s.isSingle() && M.has(e),
        v = l || g ? null : s.take(),
        y = !u && c.wantsSmall() && !v?.[0][5],
        b = y ? null : v;
      if ((v && y && (c.skips(v[1]), s.discard()), (_ = (r && _) || q()), t && c.expects(d), g))
        return;
      let x = (n = _) => {
        if (a >= R && a - P > 12) {
          let r = c.isClose() || (o?.isDue(e) && !b?.[0][4]?.length),
            i = d.grids.map((e, t) => (t !== 3 || (o && m && r) ? e : { ...e, cols: 0 }));
          if (s.draw(i, f, n, e, c.wantsSmall())) {
            let n = () => {
              M.set(e, (j = p.performance.now()));
            };
            M = new Map([...M].slice(-3));
            P = t ? a : P;
            n();
            p.setTimeout(n);
          }
        }
      };
      if ((b && u && !s.isCut() && (s.show(), x()), b && me(d, ...b))) {
        G();
        return;
      }
      if (t && b && s.shownAt() === b[1]) {
        ot.add(s);
      }
      let C = Math.min(a - te || 0, et);
      if (
        ((F = !v && a >= R && !_.includes(0) ? F + C : 0),
        (te = a),
        b ? fe(e, Math.max(M.get(b[1]) ?? b[1], N)) : F > $e)
      ) {
        let [e, t] = tt.get(i) ?? [-1 / 0, 0],
          n = a - e < Qe ? Math.min(t * 2, 3e5) : Qe;
        tt.set(i, [a + n, n]);
        ae(a + n);
        return;
      }
      if (!t && !r && a >= R && de(e)) {
        G();
        return;
      }
      x();
      if (u && !b && !(o && m)) {
        s.show(() => c.admitsUnread(d));
      }
      let w = p.performance.now() - a - V;
      V = 0;
      ne += w;
      R = Math.max(R, L && (b || j >= a) ? a + w * 3 : 0);
      if (b) {
        N = e;
        L = u ? L : ue(e, ne);
        ne = 0;
        o?.paint(n, s.copy(), b[1], (...e) => m && c.wantsCopy(...e));
      } else {
        if (a - e < Je * 3 && (u || (s.isCrowded() && (s.isSingle() || !M.has(e))))) {
          S = p.setTimeout(he, 4, e, !0);
        }
      }
    } catch {
      G();
    }
  }
  function J() {
    if (
      (([D, O, k] = [NaN, 0, 0]),
      ([z, V, H] = [NaN, 0, 0]),
      (U = i.clientWidth),
      (W = i.clientHeight),
      U > 0 && W > 0)
    )
      try {
        let t = ce(Te(a, U, W));
        if (t === null) throw e(Error("can't be played"), "can't be played", "literal");
        s.open(n);
        n.setAttribute("src", l(t.markup).replace(",", `;play=${Math.random()},`));
      } catch {
        G();
      }
  }
  function ge() {
    if (m.visibilityState === "visible") {
      K();
    } else {
      re();
      c.skips(s.drop());
      w = NaN;
      T = 0;
      E = 0;
      [z, H] = [NaN, 0];
      [D, O, k] = [NaN, 0, 0];
    }
  }
  let _e = new p.ResizeObserver(() => {
    if (!v && se()) {
      ie();
      if (U === 0 || W === 0) {
        J();
      } else {
        C = p.setTimeout(() => {
          C = null;
          J();
        }, 150);
      }
    }
    K();
  });
  _e.observe(i);
  d.set(i, (e) => {
    let t = s.cover?.(+(n.isConnected && !o) * q()[2], e ? void 0 : h.backgroundColor),
      { width: r, height: i } = at.get(s) ?? {};
    return t && [t, le(r, i)];
  });
  m.addEventListener("visibilitychange", ge);
  n.addEventListener("load", K);
  n.addEventListener("error", G);
  let [ve = 0] = tt.get(i) ?? [];
  return (
    ve > p.performance.now() ? ae(ve) : J(),
    K(),
    () => {
      v = y = !0;
      it.set(s, [ee, F]);
      re();
      ie();
      p.clearTimeout(I);
      _e.disconnect();
      m.removeEventListener("visibilitychange", ge);
      n.removeEventListener("load", K);
      n.removeEventListener("error", G);
    }
  );
}
export {
  nt as veilColors,
  ce as checkSvg,
  ct as levelsOf,
  w as isWithinLimits,
  qe as createScreen,
  Ce as createFrost,
  ut as playMovingSvg,
  de as pinColorScheme,
  pe as shaderAndSvgOf,
  me as withShaderAsSvg,
};
