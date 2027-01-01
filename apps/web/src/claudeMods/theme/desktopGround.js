// Ported from Claude Desktop 7.37095.0 (pretty/c95e4d2cf-BIj2DkPt.js `yi` and its helpers): reads a
// still ground (`backdrop: {color | gradient | vector}`) into a style and an optional drawing.
// Re-port, never hand-edit. Changes: `U` is a plain object check. Types: the .d.ts.
const U = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var ii = /[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/y,
  ai = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
function oi(e) {
  if (e.length > 16384) return !1;
  let t = 0,
    n = () => {
      for (
        ;
        t < e.length &&
        ` 	
\r`.includes(e.charAt(t));
      )
        t += 1;
    },
    r = () => {
      n();
      if (e.charAt(t) === ",") {
        t += 1;
        n();
      }
    },
    i = () => {
      ii.lastIndex = t;
      let n = ii.exec(e);
      return n === null || !(Math.abs(Number(n[0])) <= 1e6) ? !1 : ((t = ii.lastIndex), !0);
    },
    a = () => {
      let n = e.charAt(t) === "0" || e.charAt(t) === "1";
      return ((t += +!!n), n);
    };
  if ((n(), e.charAt(t).toLowerCase() !== "m")) return !1;
  let o = "";
  for (n(); t < e.length; n()) {
    let s = e.charAt(t).toLowerCase();
    if (Object.hasOwn(ai, s)) {
      if (((t += 1), (o = s === "z" ? "" : s), s === "z")) continue;
      n();
    } else if (o === "") return !1;
    else r();
    for (let e = 0; e < ai[o]; e += 1)
      if ((e > 0 && r(), !(o === "a" && (e === 3 || e === 4) ? a() : i()))) return !1;
  }
  return !0;
}
var si =
    /^(?:#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|(?:rgb|hsl)a?\([0-9.,%/ deg-]{1,59}\))$/,
  ci = new Set([
    "surface-0",
    "surface-1",
    "surface-2",
    "surface-3",
    "text-primary",
    "text-secondary",
    "text-muted",
    "text-disabled",
    "fill-primary",
    "on-primary",
    "border",
    "border-strong",
    "border-stronger",
    ...["accent", "danger", "success", "warning", "pro"].flatMap((e) => [
      `fill-${e}`,
      `text-${e}`,
      `bg-${e}`,
      `on-${e}`,
      `border-${e}`,
    ]),
  ]);
function li(e) {
  if (!(typeof e != "string" || e.length > 64))
    return ci.has(e)
      ? `var(--cds-${e})`
      : e === "transparent" ||
          (si.test(e) &&
            (typeof CSS > "u" || typeof CSS.supports != "function" || CSS.supports("color", e)))
        ? e
        : void 0;
}
function ui(e) {
  return typeof e == "number" && e >= 1 && e <= 256 ? e : void 0;
}
function di(e) {
  let [t, n] = (Array.isArray(e) && e.length === 2 ? e : [e, e]).map(ui);
  return t === void 0 || n === void 0 ? void 0 : [t, n];
}
function fi(e) {
  if (e.size === void 0) return {};
  let t = Array.isArray(e.size) ? di(e.size) : void 0;
  return t === void 0 ? void 0 : { size: t };
}
function pi(e) {
  return e != null;
}
function mi(e) {
  return Object.fromEntries(Object.entries(e).filter(([, e]) => e !== null));
}
function hi(e) {
  return e === void 0 || typeof e == "boolean";
}
function gi(e) {
  let { stops: t, shape: n } = e,
    r = fi(e);
  if (
    r === void 0 ||
    !hi(e.repeat) ||
    (n !== void 0 && n !== "linear" && n !== "radial") ||
    !Array.isArray(t) ||
    t.length < 2 ||
    t.length > 16
  )
    return null;
  let i = 0,
    a = [];
  for (let [e, n] of t.entries()) {
    let r = U(n) ? mi(n) : { color: n },
      o = li(r.color),
      s = r.at ?? e / (t.length - 1);
    if (o === void 0 || typeof s != "number" || !(s >= i && s <= 1)) return null;
    i = s;
    a.push(`${o} ${s * 100}%`);
  }
  let { angle: o } = e;
  if (o !== void 0 && !(typeof o == "number" && Math.abs(o) <= 360)) return null;
  let s =
      n === "radial"
        ? `radial-gradient(ellipse closest-side, ${a.join(", ")})`
        : `linear-gradient(${o ?? 180}deg, ${a.join(", ")})`,
    c = e.repeat === !0 && r.size !== void 0;
  return {
    style: {
      backgroundImage: s,
      backgroundRepeat: c ? "repeat" : "no-repeat",
      ...(c &&
        r.size !== void 0 && {
          backgroundSize: `${r.size[0]}px ${r.size[1]}px`,
        }),
    },
  };
}
function _i(e, t) {
  let n = U(e) ? mi(e) : { d: e };
  if (typeof n.d != "string" || !oi(n.d)) return;
  let { strokeWidth: r } = n,
    i = typeof r == "number" && r > 0 && r <= 64;
  if (r !== void 0 && !i) return;
  let a = n.color ?? t;
  if (a === void 0) return null;
  let o = li(a);
  if (o !== void 0) return i ? { d: n.d, color: o, strokeWidth: r } : { d: n.d, color: o };
}
function vi(e) {
  let t = di(e.viewBox),
    n = fi(e);
  if (
    t === void 0 ||
    n === void 0 ||
    !hi(e.repeat) ||
    (e.color !== void 0 && li(e.color) === void 0) ||
    !Array.isArray(e.paths) ||
    e.paths.length > 64
  )
    return null;
  let r = e.paths.map((t) => _i(t, e.color));
  if (r.includes(void 0)) return null;
  let i = r.filter((e) => e != null);
  if (i.length === 0) return null;
  let [a, o] = t,
    [s, c] = n.size ?? t;
  return {
    style: {},
    drawing: {
      width: a,
      height: o,
      paths: i,
      ...(e.repeat === !0 && { tile: { width: s, height: c } }),
    },
  };
}
function yi(e) {
  if (!U(e) || pi(e.scene) || pi(e.glass)) return null;
  let { color: t, gradient: n, vector: r } = e;
  if ([t, n, r].filter(pi).length !== 1) return null;
  if (pi(t)) {
    let e = li(t);
    return e === void 0 ? null : { style: { backgroundColor: e } };
  }
  return U(n) ? gi(mi(n)) : U(r) ? vi(mi(r)) : null;
}
export { yi as parseStillGround };
