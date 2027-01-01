// Ported from Claude Desktop 7.37095.0 (pretty/cfc3e194a-themestyle.js, `nb` from c2719cf1b): the
// `style` parser, its CSS variables and marks, each message's variant, and the tilt. Re-port, never
// hand-edit. Changes: shimmed imports, T3's message boxes in `ln`, and observeResize for the tilt.
import { observeResize } from "../../lib/observeResize";
const N = {
  font: {
    sans: { cssVar: "var(--cds-font-sans)" },
    voice: { cssVar: "var(--cds-font-voice)" },
    mono: { cssVar: "var(--cds-font-mono)", ui: { cssVar: "var(--cds-font-mono-ui)" } },
  },
  pad: {
    xs: { cssVar: "var(--cds-pad-xs)" },
    sm: { cssVar: "var(--cds-pad-sm)" },
    md: { cssVar: "var(--cds-pad-md)" },
    lg: { cssVar: "var(--cds-pad-lg)" },
  },
};
const ae = (e) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(e.toWellFormed())}`;
var F = ["color", "fontFamily", "fontSize", "fontWeight", "italic", "letterSpacing", "lineHeight"],
  fe = [
    "backgroundColor",
    "fill",
    "radius",
    "borderColor",
    "borderWidth",
    "shadow",
    "padding",
    "paddingX",
    "paddingY",
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
  ],
  pe = {
    Text: F,
    Heading: F,
    UserMessage: [...F, ...fe, "rotate"],
    AssistantMessage: [...F, ...fe, "rotate"],
    ToolUse: ["color", "fontFamily", ...fe],
  },
  me = ["Text", "Heading", "UserMessage", "AssistantMessage", "ToolUse"],
  he = ["sans", "serif", "mono", "code", "cursive"],
  ge = ["regular", "medium", "semibold", "bold"],
  _e = [
    ["paddingTop", "paddingY"],
    ["paddingRight", "paddingX"],
    ["paddingBottom", "paddingY"],
    ["paddingLeft", "paddingX"],
  ],
  ve = {
    fontSize: [11, 28],
    letterSpacing: [-1, 4],
    lineHeight: [12, 48],
    borderWidth: [0, 8],
    rotate: [-3, 3],
  },
  ye = [0, 48],
  be = [0, 64],
  xe = [-16, 16],
  Se = [0, 32],
  Ce = [1, 256],
  we = 16384,
  Te = 1e6,
  Ee = 1500,
  De = 65536,
  Oe = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,63}$/,
  ke =
    /^(?:surface-[0-3]|text-(?:primary|secondary|muted|disabled)|fill-primary|on-primary|border(?:-strong|-stronger)?|(?:fill|text|bg|on|border)-(?:accent|danger|success|warning|pro)|(?:bg|text)-(?:user|assistant)-message)$/,
  Ae = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i,
  je = /^(rgb|hsl)a?\(([\d.,%/ deg-]{1,59})\)$/,
  Me = /^(-?(?:\d+(?:\.\d*)?|\.\d+))(%|deg)?$/,
  Ne = /([a-df-z])([^a-df-z]*)/gi,
  Pe = / ?,? ?([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)/iy,
  Fe = / ?,? ?([01])/y,
  Ie = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 },
  I = class extends Error {};
function Le(e) {
  try {
    if (!Re(e))
      throw new I(
        `style may hold at most ${Ee} values, counting every field and list entry, and ${De} characters of text`,
      );
    let t = L(e, "style", me),
      n = {};
    for (let e of me) {
      let r = t[e],
        i = `style.${e}`;
      if (Array.isArray(r) && e.endsWith("Message")) {
        n[e] = z(r, i, [1, 4]).map((t, n) => Ze(t, `${i}[${n}]`, e));
      } else {
        if (r !== void 0) {
          n[e] = [Ze(r, i, e)];
        }
      }
    }
    if (Object.keys(n).length === 0) throw new I(`style needs at least one of ${me.join(", ")}`);
    return n;
  } catch (e) {
    if (e instanceof I) return e.message;
    throw e;
  }
}
function Re(e) {
  let t = [e],
    n = 0;
  for (let e of t)
    if (typeof e == "string") n += e.length;
    else if (typeof e == "object" && e) {
      let n = Array.isArray(e) ? e.length : Object.keys(e).length;
      if (t.length + n > Ee) return !1;
      t.push(...Object.values(e));
    }
  return n <= De;
}
function L(e, t, n) {
  if (typeof e != "object" || !e || Array.isArray(e))
    throw new I(`${t} is an object with any of ${n.join(", ")}`);
  let r = Object.keys(e).find((e) => !n.includes(e));
  if (r !== void 0)
    throw new I(
      `${t} takes no "${r.slice(0, 32).replace(/[^ -~]/g, "?")}": it takes ${n.join(", ")}`,
    );
  return Object.fromEntries(Object.entries(e));
}
function R(e, t, [n, r], i = "points") {
  if (typeof e != "number" || !(e >= n && e <= r))
    throw new I(`${t} is a number of ${i}, ${n} to ${r}`);
  return e;
}
function z(e, t, [n, r]) {
  if (!Array.isArray(e) || e.length < n || e.length > r)
    throw new I(`${t} is a list of ${n === r ? n : `${n} to ${r}`}`);
  return Array.from(e);
}
function ze(e, t) {
  if (typeof e != "boolean") throw new I(`${t} is true or false`);
  return e;
}
function Be(e, t, n, r) {
  let [i = 0, a = i, o = i, s = i] = Array.isArray(e)
    ? z(e, t, [4, 4]).map((e, i) => R(e, `${t}[${i}]`, n, r))
    : [R(e, t, n, r)];
  return [i, a, o, s];
}
function Ve(e, t, n) {
  let [r = 1, i = 1] = z(e, t, [2, 2]).map((e, r) => R(e, `${t}[${r}]`, Ce, n));
  return [r, i];
}
function He(e) {
  let [t = 0, n = 0, r = 0, i = 255] = (
    (e.length <= 5 ? e.slice(1).replace(/./g, "$&$&") : e.slice(1)).match(/../g) ?? []
  ).map((e) => Number.parseInt(e, 16));
  return [t, n, r, i / 255];
}
function Ue(e) {
  let [, t, n = ""] = je.exec(e) ?? [],
    r = n
      .trim()
      .split(/[ ,/]+/)
      .map((e) => Me.exec(e)),
    i = t === "hsl";
  if (
    r.length < 3 ||
    r.length > 4 ||
    r.some((e, t) => e === null || e[2] === (i && t === 0 ? "%" : "deg"))
  )
    return;
  let [a = 0, o = 0, s = 0, c = 1] = r.map((e, t) => {
      let n = Number(e?.[1]);
      if (i && t === 0) return n;
      let r = e?.[2] === "%" ? 100 : t === 3 ? 1 : i ? 100 : 255;
      return Math.min(1, Math.max(0, n / r));
    }),
    l = o * Math.min(s, 1 - s),
    [u = 0, d = 0, f = 0] = (
      i
        ? [0, 8, 4].map((e) => {
            let t = (((e + a / 30) % 12) + 12) % 12;
            return s - l * Math.max(-1, Math.min(t - 3, 9 - t, 1));
          })
        : [a, o, s]
    ).map((e) => Math.round(e * 255));
  return [u, d, f, c];
}
function B(e, t) {
  let n = typeof e == "string" ? e : "";
  if (ke.test(n)) return { name: n };
  let r = n === "transparent" ? [0, 0, 0, 0] : Ae.test(n) ? He(n) : Ue(n);
  if (r === void 0)
    throw new I(
      `${t} is a color: #hex, rgb(), hsl(), transparent or a ThemeColorName such as text-primary`,
    );
  return { rgba: r };
}
function We(e, t, n) {
  let r = z(e, t, [1, 8]),
    i = r.pop(),
    a = he.find((e) => e === i);
  if (a === void 0)
    throw new I(`${t} ends with one of ${he.join(", ")}, for when no font before it is there`);
  if (n === "ToolUse" && r.length > 0)
    throw new I(`${t} takes one of ${he.join(", ")} alone, such as ["mono"]`);
  return {
    names: r.map((e, n) => {
      if (typeof e != "string" || !Oe.test(e))
        throw new I(
          `${t}[${n}] is a font name: 1 to 64 letters, digits, spaces, _ and -, starting with a letter or digit`,
        );
      return e;
    }),
    generic: a,
  };
}
function Ge(e, t) {
  let n = L(e, t, ["stops", "angle", "shape", "size", "repeat"]),
    r = z(n.stops, `${t}.stops`, [2, 16]),
    { shape: i = "linear", angle: a = 180, repeat: o = !1 } = n,
    s = n.size === void 0 ? null : Ve(n.size, `${t}.size`),
    c = 0;
  if (i !== "linear" && i !== "radial") throw new I(`${t}.shape is linear or radial`);
  return {
    kind: "gradient",
    shape: i,
    angle: R(a, `${t}.angle`, [-360, 360], "degrees"),
    stops: r.map((e, n) => {
      let i = `${t}.stops[${n}]`,
        { at: a = n / (r.length - 1), color: o } =
          typeof e == "string" ? { color: e } : L(e, i, ["at", "color"]);
      if (typeof a != "number" || !(a >= c && a <= 1))
        throw new I(`${i} is out of place: stops run in order, from 0 to 1`);
      return ((c = a), { at: a, color: B(o, i) });
    }),
    tile: ze(o, `${t}.repeat`) ? s : null,
  };
}
function Ke(e, t) {
  let n = new I(
    `${t} is SVG path data that starts with M, whole, of at most ${we} characters and no number past ${Te}`,
  );
  if (typeof e != "string" || e.length > we || !/^\s*m/i.test(e)) throw n;
  return Array.from(e.matchAll(Ne), ([, e = "", t]) => {
    let r = e.toLowerCase(),
      i = (t ?? "").replace(/\s+/g, " ").trimEnd(),
      a = Ie[r] ?? NaN,
      o = [];
    for (let e = 0; e < i.length;) {
      let t = o.length % a,
        s = r === "a" && (t === 3 || t === 4) ? Fe : Pe;
      s.lastIndex = e;
      let c = Number(s.exec(i)?.[1]);
      if (!(Math.abs(c) <= Te)) throw n;
      o.push(c);
      e = s.lastIndex;
    }
    if (a === 0 ? o.length > 0 : o.length === 0 || o.length % a !== 0) throw n;
    return e + o.join(" ");
  }).join("");
}
function qe(e, t) {
  let n = L(e, t, ["viewBox", "paths", "color", "size", "repeat", "slice"]),
    r = Ve(
      typeof n.viewBox == "number" ? [n.viewBox, n.viewBox] : n.viewBox,
      `${t}.viewBox`,
      "units",
    ),
    i = n.size === void 0 ? r : Ve(n.size, `${t}.size`),
    a = n.color === void 0 ? void 0 : B(n.color, `${t}.color`);
  return {
    kind: "vector",
    viewBox: r,
    paths: z(n.paths, `${t}.paths`, [1, 64]).map((e, n) => {
      let r = `${t}.paths[${n}]`,
        {
          d: i,
          color: o,
          strokeWidth: s,
        } = typeof e == "string" ? { d: e } : L(e, r, ["d", "strokeWidth", "color"]);
      return {
        d: Ke(i, r),
        color: (o === void 0 ? a : void 0) ?? B(o, `${r}.color`),
        strokeWidth: s === void 0 ? null : R(s, `${r}.strokeWidth`, [0.1, 64]),
      };
    }),
    size: i,
    repeat: ze(n.repeat ?? !1, `${t}.repeat`),
    slice: n.slice === void 0 ? null : Je(n.slice, `${t}.slice`, r, i),
  };
}
function Je(e, t, [n, r], i) {
  let a = Be(e, t, [0, Ce[1]], "viewBox units"),
    [o, s, c, l] = a,
    u = i[0] / n,
    d = i[1] / r,
    f = [o * d, s * u, c * d, l * u];
  if (o + c >= r || l + s >= n)
    throw new I(`${t} leaves no middle: opposite cuts must add up to less than the viewBox's side`);
  if (Math.max(...f) > 48)
    throw new I(`${t} draws an edge ${Math.ceil(Math.max(...f))} points wide, and the most is 48`);
  return { cuts: a, widths: f };
}
function Ye(e, t) {
  let { gradient: n, vector: r } = L(e, t, ["gradient", "vector"]);
  if ((n === void 0) == (r === void 0))
    throw new I(`${t} needs exactly one of gradient and vector`);
  return n === void 0 ? qe(r, `${t}.vector`) : Ge(n, `${t}.gradient`);
}
function Xe(e, t) {
  if (e === "none") return e;
  let n = L(e, t, ["x", "y", "blur", "color"]),
    { x: r = 0, y: i = 0, blur: a = 0 } = n;
  return {
    x: R(r, `${t}.x`, xe),
    y: R(i, `${t}.y`, xe),
    blur: R(a, `${t}.blur`, Se),
    color: B(n.color, `${t}.color`),
  };
}
function Ze(e, t, n) {
  let r = L(e, t, pe[n]),
    i = {};
  for (let e of ["color", "backgroundColor", "borderColor"]) {
    if (r[e] !== void 0) {
      i[e] = B(r[e], `${t}.${e}`);
    }
  }
  if (typeof r.lineHeight == "number" && r.lineHeight < 4)
    throw new I(`${t}.lineHeight is points, not a multiple of the font size: 24, not 1.5`);
  for (let e of ["fontSize", "letterSpacing", "lineHeight", "borderWidth", "rotate"]) {
    if (r[e] !== void 0) {
      i[e] = R(r[e], `${t}.${e}`, ve[e], e === "rotate" ? "degrees" : "points");
    }
  }
  if ((i.lineHeight ?? 1 / 0) < (i.fontSize ?? 0))
    throw new I(`${t}.lineHeight is less than its fontSize, so lines would overlap`);
  for (let [e, n] of _e)
    for (let a of ["padding", n, e]) {
      if (r[a] !== void 0) {
        i[e] = R(r[a], `${t}.${a}`, ye);
      }
    }
  if (r.fontWeight !== void 0) {
    let e = ge.findIndex((e) => e === r.fontWeight);
    if (e < 0) throw new I(`${t}.fontWeight is one of ${ge.join(", ")}`);
    i.fontWeight = 400 + e * 100;
  }
  return (
    r.fontFamily !== void 0 && (i.fontFamily = We(r.fontFamily, `${t}.fontFamily`, n)),
    r.italic !== void 0 && (i.italic = ze(r.italic, `${t}.italic`)),
    r.fill !== void 0 && (i.fill = Ye(r.fill, `${t}.fill`)),
    r.radius !== void 0 && (i.radius = Be(r.radius, `${t}.radius`, be)),
    r.shadow !== void 0 && (i.shadow = Xe(r.shadow, `${t}.shadow`)),
    i
  );
}
var Tt = [0, 1, 2, 3],
  Et = [0.2126, 0.7152, 0.0722];
function W(e) {
  let t = e / 255;
  return t <= 0.04045 ? t / 12.92 : ((t + 0.055) / 1.055) ** 2.4;
}
function Dt(e) {
  return Et.reduce((t, n, r) => t + n * W(e[r] ?? 0), 0);
}
function Ot(e, t, n) {
  return [n(e[0], t[0]), n(e[1], t[1]), n(e[2], t[2]), 1];
}
function G(e, t, n) {
  return Ot(e, t, (e, t) => e * n + t * (1 - n));
}
function K(e, [t, n]) {
  return [G(e, t, e[3]), G(e, n, e[3])];
}
function kt(e, t) {
  return [Ot(e[0], t[0], Math.min), Ot(e[1], t[1], Math.max)];
}
function At(e, t) {
  return kt(t, K(e, t));
}
function jt(e, t, n) {
  let r = e.stops.map(({ color: e }) => K(n(e), t));
  return e.tile === null
    ? r.slice(1).flatMap((e, t) => {
        let n = r[t] ?? e,
          i = (t) => [G(e[0], n[0], t / 8), G(e[1], n[1], t / 8)];
        return Array.from({ length: 8 }, (e, t) => kt(i(t), i(t + 1)));
      })
    : [r.reduce(kt)];
}
function Mt({ fill: e }) {
  return e?.kind === "vector" && e.slice !== null;
}
function Nt(e, t, n, r, i) {
  let { fill: a, shadow: o, backgroundColor: s } = e,
    c = o === void 0 || o === "none" ? n : At(i(o.color), n),
    l = Mt(e) ? c : s === void 0 ? r : K(i(s), n);
  if (a?.kind !== "vector") return a === void 0 ? [l] : jt(a, l, i);
  let u = a.paths.reduce((e, { color: t }) => At(i(t), e), l);
  return [t === void 0 ? u : K(i(t), u)];
}
function Pt(e, [t, n]) {
  let r = (r) =>
    Et.reduce((i, a, o) => {
      let [s = 0, c = 0, l = 0] = [t[o], n[o], e[o]],
        u = (c - s) / Tt.length,
        d = (t) => l * e[3] + t * (1 - e[3]),
        f = Tt.map((e) => {
          let [t, n] = [s + u * e, s + u * (e + 1)];
          return r ? W(d(t)) - 3 * W(n) : W(t) - 3 * W(d(n));
        });
      return i + a * Math.min(...f);
    }, 0) >= 0.1;
  return r(!0) ? "lighter" : r(!1) ? "darker" : void 0;
}
function q(e, t) {
  let n = new Set(t.flatMap((t) => e.map((e) => Pt(e, t))));
  return n.size === 1 && !n.has(void 0);
}
var Ft = { name: "text-primary" },
  It = [NaN, NaN, NaN, NaN],
  Lt = [
    [0, 0, 0, 1],
    [255, 255, 255, 1],
  ],
  Rt = {
    sans: N.font.sans.cssVar,
    serif: N.font.voice.cssVar,
    mono: N.font.mono.ui.cssVar,
    code: N.font.mono.cssVar,
    cursive: "cursive",
  },
  zt = {
    "bg-user-message": "surface-2",
    "bg-assistant-message": "surface-2",
    "text-user-message": "text-primary",
    "text-assistant-message": "text-primary",
  };
function Vt(e) {
  if (e === void 0) return;
  let t = Number.parseInt(e.slice(1), 16);
  return { rgba: [t >> 16, (t >> 8) & 255, t & 255, 1] };
}
function Ht(e, t) {
  return "name" in e ? (Vt(t.messageColors[e.name]) ?? { name: zt[e.name] ?? e.name }) : e;
}
function Ut(e, t) {
  let n = Le({ Text: { color: t.literalOf(e) } }),
    r = typeof n == "string" ? void 0 : n.Text?.[0]?.color;
  return r !== void 0 && "rgba" in r ? r.rgba : It;
}
function Wt(e, t) {
  let n = Ht(e, t);
  return "name" in n ? Ut(n.name, t) : n.rgba;
}
function J(e, t) {
  return `rgba(${Wt(e, t).join(", ")})`;
}
function Gt([e, t, n, r], i) {
  return [e, t, n, r * i];
}
function Kt(e, t) {
  let n = Ht(e, t);
  return "name" in n ? `var(--cds-${n.name})` : J(n, t);
}
function qt(e) {
  if ("name" in e)
    return e.name.startsWith("fill-") ? { name: e.name.replace("fill-", "on-") } : void 0;
  let t = Dt(e.rgba) > 0.179 ? 0 : 255;
  return e.rgba[3] < 0.5 ? void 0 : { rgba: [t, t, t, 1] };
}
function Y(...e) {
  return e.map((e) => `${e}px`).join(" ");
}
function Jt(e, t) {
  let n = e.stops.map(({ at: e, color: n }) => `${J(n, t)} ${e * 100}%`).join(", ");
  return e.shape === "radial"
    ? `radial-gradient(ellipse closest-side, ${n})`
    : `linear-gradient(${e.angle}deg, ${n})`;
}
function Yt(e, t) {
  let n = e.paths.map(({ d: e, color: n, strokeWidth: r }) => {
      let i = J(n, t);
      return r === null
        ? `<path d="${e}" fill="${i}" fill-rule="evenodd"/>`
        : `<path d="${e}" fill="none" stroke="${i}" stroke-width="${r}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
    }),
    [r, i] = e.size;
  return `url("${ae(`<svg xmlns="http://www.w3.org/2000/svg" width="${r}" height="${i}" viewBox="0 0 ${e.viewBox.join(" ")}" preserveAspectRatio="none">${n.join("")}</svg>`)}")`;
}
function Xt(e, t) {
  let { fontFamily: n, fontSize: r, lineHeight: i } = e,
    a = t.keepsOwnFont ? {} : e,
    o = i === void 0 ? r && Math.round(r * 1.45) : Math.max(i, r ?? 0);
  return {
    ink: e.color && J(e.color, t),
    family:
      a.fontFamily &&
      n &&
      [...n.names.map((e) => `"${t.fontNames.get(e) ?? e}"`), Rt[n.generic]].join(", "),
    size: r === void 0 ? void 0 : Y(r),
    leading: o === void 0 ? void 0 : Y(o),
    weight: a.fontWeight?.toString(),
    slant: a.italic === void 0 ? void 0 : a.italic ? "italic" : "normal",
    tracking: a.letterSpacing === void 0 ? void 0 : Y(a.letterSpacing),
  };
}
function X(e) {
  return (e.backgroundColor ?? e.fill) !== void 0;
}
function Zt(e) {
  return [
    e.backgroundColor,
    e.fill,
    e.radius,
    e.borderColor,
    e.borderWidth,
    e.shadow,
    e.paddingTop,
    e.paddingRight,
    e.paddingBottom,
    e.paddingLeft,
    e.rotate,
  ].some((e) => e !== void 0);
}
function Qt(e, t, n) {
  let { shadow: r } = e;
  if (r === void 0 || r === "none") return e;
  let i = (r.blur || 0.1) / (Mt(e) ? 1 : 2),
    a = t - Math.max(Math.abs(r.x), Math.abs(r.y)),
    o = (e, t) => e * (1 + Math.exp((1.7 * t) / i)),
    [s, c, l, u] = Wt(r.color, n),
    d = Math.min(u, o(0.06, a), e.rotate ? o(0.19, a - 8) : 1);
  return { ...e, shadow: { ...r, color: { rgba: [s, c, l, d] } } };
}
function $t(e, t, n) {
  let { fill: r, shadow: i, borderColor: a, borderWidth: o } = e,
    s = r?.kind === "vector" ? r.slice : null,
    c = [e.paddingTop, e.paddingRight, e.paddingBottom, e.paddingLeft].map((e, n) =>
      e === void 0 ? `max(${t[n % 2]}, ${Y(s?.widths[n] ?? 0)})` : Y(e),
    ),
    l = i === void 0 || i === "none" ? i : `${Y(i.x, i.y, i.blur)} ${J(i.color, n)}`,
    u = { padding: c.join(" "), tilt: e.rotate ? `${e.rotate}deg` : void 0 };
  if (r?.kind === "vector" && s !== null)
    return {
      ...u,
      ground: "transparent",
      shadow: "none",
      art: `${Yt(r, n)} ${s.widths.join(" ")} fill / ${Y(...s.widths)} / 0 ${r.repeat ? "round" : "stretch"}`,
      "art-shadow": l === void 0 || l === "none" ? void 0 : `drop-shadow(${l})`,
    };
  let d = r?.kind === "vector" ? (r.repeat ? r.size : null) : r?.tile,
    f = a !== void 0 || o !== void 0;
  return {
    ...u,
    ground: e.backgroundColor && J(e.backgroundColor, n),
    image: r && (r.kind === "vector" ? Yt(r, n) : Jt(r, n)),
    tile: d ? Y(...d) : "100% 100%",
    border: f ? `${Y(o ?? 1)} solid ${Kt(a ?? { name: "border" }, n)}` : void 0,
    radius: e.radius && Y(...e.radius),
    shadow: l ?? (X(e) ? "none" : void 0),
  };
}
function en(e, t, n) {
  let r = e.borderColor && { rgba: [0, 0, 0, 0] },
    { padding: i, tilt: a, border: o, radius: s } = $t({ ...e, borderColor: r }, t, n);
  return { padding: i, tilt: a, border: o, radius: s };
}
function tn({ shadow: e, rotate: t }) {
  return (
    (e === void 0 || e === "none" ? 0 : Math.max(Math.abs(e.x), Math.abs(e.y)) + e.blur) +
    (t ? 8 : 0)
  );
}
function nn(e, t, n, r) {
  let i = Vt(r.messageColors[`bg-${n}-message`]),
    a = Vt(r.messageColors[`text-${n}-message`]);
  return (e ?? [{}]).map((e) => {
    let n = e.backgroundColor ?? i,
      o = e.color ?? (e.backgroundColor === void 0 ? a : void 0) ?? t?.color ?? (n && qt(Ht(n, r)));
    return { ...t, ...e, backgroundColor: n, color: o };
  });
}
function rn(e, t) {
  let n = new Map(),
    r = [],
    i = (e, t) => {
      for (let [r, i] of Object.entries(t)) {
        if (i !== void 0) {
          n.set(`--engine-${e}-${r}`, i);
        }
      }
    },
    a = (e, n) => (t.isForOtherMode && !n ? { ...e, color: void 0 } : e),
    [o] = e.Text ?? [],
    [s] = e.Heading ?? [],
    [c] = e.ToolUse ?? [],
    l = nn(e.UserMessage, o, "user", t),
    u = nn(e.AssistantMessage, o, "assistant", t),
    d = c?.backgroundColor,
    f = [
      ["user", l],
      ["reply", u],
      ["tool", c === void 0 ? [] : [{ ...c, color: c.color ?? (d && qt(Ht(d, t))) }]],
    ],
    p = (e) => Wt(e, t),
    m = (e) => p({ name: e }),
    h = (e) => [m(e), m(e)],
    g = (e, t) => t.flatMap((t) => [t, K(e, t)]),
    _ = t.isOverBackdrop ? Lt : [0, 1, 2, 3].map((e) => h(`surface-${e}`)).reduce(kt),
    v = Ut("bg-user-message", t),
    y = { user: t.isOverBackdrop ? _ : K(v, _), reply: At(v, _), tool: _ },
    b = m("fill-ghost-hover"),
    x = ["primary", "secondary", "muted", "accent"].map((e) => m(`text-${e}`)),
    S = !1,
    C = (e, t) => (e.color === void 0 || t(p(e.color)) ? e : ((S = !0), { ...e, color: void 0 })),
    w = [];
  for (let [e, o] of f) {
    let s = o.map((e) => a(e, X(e))),
      c = s.some(Zt),
      l = s.some((e) => e.color !== void 0),
      u = e === "tool" ? [N.pad.xs.cssVar, N.pad.sm.cssVar] : [N.pad.md.cssVar, N.pad.lg.cssVar],
      d = 10.5 - (e === "tool" ? 6 : 0);
    s.forEach((n, r) => {
      let a = Qt(n, d, t),
        o = (n) => {
          let r = Nt(a, n, _, y[e], p),
            i = g(b, r),
            o = X(a) ? l || !q(x, i) : l && !t.isOverBackdrop,
            s = a.color ?? (o ? Ft : void 0);
          return {
            plate: n,
            fills: r,
            grounds: i,
            color: s,
            holds: s === void 0 || q([p(s)], i),
          };
        },
        s = o(),
        {
          plate: c,
          fills: f,
          grounds: h,
          color: v,
          holds: S,
        } = s.holds || !Mt(a) ? s : o(a.backgroundColor),
        T = { ...a, color: v },
        E = C(T, () => S),
        D = E !== T,
        O = p(E.color ?? Ft),
        k = g(Gt(O, 0.1), h),
        A = q([O, Gt(O, 0.85)], k);
      if (
        (i(`${e}-${r}`, {
          ...Xt(E, t),
          ...(D ? en : $t)(a, u, t),
          plate: c && S ? J(c, t) : void 0,
          step: A ? "1" : "0",
        }),
        e === "reply" && w.push([O, D ? [y.reply] : A ? k : h]),
        e === "tool" && X(a) && !D)
      )
        for (let e of ["danger", "git-added", "git-removed"])
          i("tool", {
            [e]: q([m(`text-${e}`)], f) ? void 0 : J({ rgba: O }, t),
          });
    });
    r.push(
      `${e}-${s.length}`,
      ...(c ? [`${e}-box`] : []),
      ...(s.some((t, r) => n.has(`--engine-${e}-${r}-ink`)) ? [`${e}-ink`] : []),
    );
  }
  i(
    "text",
    Xt(
      C(a(o ?? {}, !1), (e) => q([e, p(Ft)], g(b, [_]))),
      t,
    ),
  );
  i(
    "heading",
    Xt(
      C(a(s ?? {}, u.every(X)), (e) => w.every(([t, n]) => q([e, t], n))),
      t,
    ),
  );
  let [T] = l;
  if (T?.backgroundColor !== void 0) {
    let e = { ...T, color: T.color ?? Ft },
      a = K(p(T.backgroundColor), h("surface-1")),
      { ink: o, family: s } = Xt(
        C(e, (e) => n.has("--engine-user-0-ground") && q([e], [a])),
        t,
      );
    i("pinned", { ground: o && J(T.backgroundColor, t), ink: o, family: s });
    r.push("pinned");
  }
  let E = f.flatMap(([, e]) => e),
    D = Math.max(...E.map(tn));
  return (
    i("style", { bleed: Y(Math.max(16, D)) }),
    r.push(
      ...(D > 0 ? ["bleeds"] : []),
      ...([...E, s].some((e) => e?.fontFamily) ? ["fonts"] : []),
    ),
    {
      variables: n,
      marks: r.join(" "),
      isTilted: E.some((e) => !!e.rotate),
      hasRefusal: S,
    }
  );
}
// From c2719cf1b `nb`: which of a list of rules a message takes, kept for its id.
function nb(e) {
  if (e === null) return;
  let t = 2166136261;
  for (let n = 0; n < e.requestId.length; n++)
    t = Math.imul(t ^ e.requestId.charCodeAt(n), 16777619);
  let n = t >>> 16;
  return `${e.component === "UserMessage" ? "user" : "reply"} 2:${n % 2} 3:${n % 3} 4:${n % 4}`;
}
// T3's message boxes; Desktop's `ln` names its own.
var ln =
  "[data-engine-styled~=user] [data-user-message-bubble], [data-engine-styled~=reply] [data-thread-find-text]";
function un(e) {
  return (
    e.type === "attributes" ||
    [...e.addedNodes].some(
      (e) => e.nodeType === e.ELEMENT_NODE && (e.matches(ln) || e.querySelector(ln) !== null),
    )
  );
}
function dn(e) {
  let t = new Map(),
    n = (e) => {
      for (let { target: t, borderBoxSize: n } of e) {
        let { inlineSize: e = 0, blockSize: r = 0 } = n[0] ?? {},
          i = Math.hypot(e, r) / 2,
          a = ((Math.atan2(8, i) * 180) / Math.PI) * (1 - r / 1500),
          o = Math.floor(a * 10) / 10;
        t.style.rotate = o > 0 ? `clamp(-${o}deg, var(--engine-tilt), ${o}deg)` : "";
      }
    },
    r = () => {
      for (let [e, n] of t) {
        if (!e.isConnected) {
          n();
          t.delete(e);
        }
      }
      for (let r of e.querySelectorAll(ln)) {
        if (!t.has(r)) {
          t.set(r, observeResize(r, n));
        }
      }
    },
    i = new MutationObserver((e) => {
      if (e.some(un)) {
        r();
      }
    });
  return (
    r(),
    i.observe(e, {
      childList: !0,
      subtree: !0,
      attributeFilter: ["data-engine-styled"],
    }),
    () => {
      i.disconnect();
      t.forEach((n, e) => {
        n();
        e.style.removeProperty("rotate");
      });
    }
  );
}
export {
  Le as parseThemeStyle,
  rn as themeStyleVariables,
  nb as styledVariant,
  dn as tiltMessages,
};
