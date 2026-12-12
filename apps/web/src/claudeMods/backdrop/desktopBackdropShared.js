// Ported from Claude Desktop 7.37095.0 (ceb23eee8-x_yazqte.js `Qi` to `na`, `Bi`, `Ui`, `Xi`;
// c6c31cf93-Cqe9F8MM.js; shared-0 `qa`, `Ja`, `Ka`, `uie`): what the moving backdrop, the frost and the
// flash hold share. Re-port, never hand-edit. Changes: shimmed imports, unused helpers cut, `uie`
// reads `userAgentData` brands and an iOS user agent directly.
const v = (e) => (e ? ((e.nodeType === 9 ? e : e.ownerDocument)?.defaultView ?? null) : null);
const J = (e) => v(e) ?? globalThis.window;
const V = (e) => v(e)?.ResizeObserver ?? globalThis.ResizeObserver;
const Hi =
  'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "PingFang SC", "PingFang TC", "Hiragino Sans", "Apple SD Gothic Neo", sans-serif';
function uie(e) {
  if (e.userAgentData?.brands?.some((t) => t.brand === "Chromium")) return "chromium";
  if (/\b(?:iPad|iPhone|iPod)\b/.test(e.userAgent)) return "safari";
  let { userAgent: t } = e;
  return /\bFirefox\//.test(t)
    ? "firefox"
    : /Chrom(e|ium)\/|\bElectron\//.test(t)
      ? "chromium"
      : /\bAppleWebKit\//.test(t)
        ? "safari"
        : "other";
}
var se = /swiftshader|llvmpipe|softpipe|basic render driver|software/i;
function w(t) {
  try {
    let n = t.getExtension("WEBGL_debug_renderer_info"),
      r = t.getParameter(n ? n.UNMASKED_RENDERER_WEBGL : t.RENDERER);
    return typeof r == "string" && se.test(r);
  } catch {
    return !1;
  }
}
var zi = new WeakMap();
function Bi(e, t) {
  ((e.style.cssText = t), zi.set(e, { text: t, written: e.getAttribute("style") ?? "" }));
}
function Ui(e) {
  let t;
  return () => {
    if (t === void 0) {
      let n = v(e),
        r = n?.getComputedStyle(e).color ?? "";
      t = n === null ? null : { color: r, font: Hi };
    }
    return t;
  };
}
function Wi(e) {
  return e.replaceAll(/"[^"]*"|'[^']*'/g, '""');
}
function Gi(e) {
  return e.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}
function Ki(e) {
  return e === 32 || e === 9 || e === 10 || e === 13;
}
function qi(e, t, n) {
  let r = e.indexOf(n, t);
  return r === -1 ? -1 : r + n.length;
}
function Ji(e, t) {
  if (e.startsWith("<?", t)) return qi(e, t + 2, "?>");
  if (e.startsWith("<!--", t)) return qi(e, t + 4, "-->");
  if (e.slice(t, t + 9).toLowerCase() !== "<!doctype") return t;
  let n = e.indexOf("[", t),
    r = e.indexOf(">", t),
    i = n !== -1 && (r === -1 || n < r) ? e.indexOf("]", n) : t,
    a = i === -1 ? -1 : e.indexOf(">", i);
  return a === -1 ? -1 : a + 1;
}
function Yi(e) {
  let t = 0;
  for (; t < e.length;)
    if (Ki(e.charCodeAt(t))) t++;
    else {
      let n = Ji(e, t);
      if (n === -1) return null;
      if (n === t) break;
      t = n;
    }
  let n = e.charAt(t + 4);
  if (!(
    e.slice(t, t + 4).toLowerCase() === "<svg" &&
    (n === ">" || n === "/" || Ki(n.charCodeAt(0)))
  ))
    return null;
  let r = "";
  for (let n = t + 4; n < e.length; n++) {
    let i = e.charAt(n);
    if (r !== "") r = i === r ? "" : r;
    else if (i === '"' || i === "'") r = i;
    else if (i === ">") return { start: t, end: n + 1 };
  }
  return null;
}
function Xi(e, t) {
  let n = Yi(e);
  if (n === null) return e;
  let r = e.slice(n.start, n.end),
    i = Wi(r),
    a = /\sfont-family\s*=/i.test(i),
    o = /\scolor\s*=/i.test(i) || t.color === "",
    s = [a ? "" : ` font-family="${Gi(t.font)}"`, o ? "" : ` color="${Gi(t.color)}"`].join(""),
    c = n.end - (r.endsWith("/>") ? 2 : 1);
  return `${e.slice(0, c)}${s}${e.slice(c)}`;
}
var Qi = { width: 64, height: 40, left: 0, top: 0, cols: 64, rows: 40 };
function $i(e = Array.from(crypto.getRandomValues(new Uint32Array(4)), (e) => e / 2 ** 32)) {
  let t = 65 + 31 * e[0],
    n = 41 + 19 * e[1],
    [, , r, i] = e;
  return {
    width: t,
    height: n,
    left: r,
    top: i,
    cols: Math.ceil(t + r),
    rows: Math.ceil(n + i),
  };
}
var ea = Uint8ClampedArray.from({ length: 1024 }, (e, t) => (t % 4 == 3 ? 255 : t >> 2));
function ta(e) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(e.toWellFormed())}`;
}
var na = new WeakMap();
export {
  J as windowOf,
  v as windowOrNull,
  V as resizeObserverOf,
  w as isSoftwareGl,
  uie as engineOf,
  Bi as setCssText,
  Ui as textLookOf,
  Xi as withTextLook,
  Qi as smallGrid,
  $i as randomGrid,
  ea as levels,
  ta as svgDataUrl,
  na as covers,
};
