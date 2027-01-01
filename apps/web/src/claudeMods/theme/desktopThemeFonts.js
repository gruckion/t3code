// Ported from Claude Desktop 7.37095.0 (pretty/cfc3e194a-themestyle.js `rt` to `pt`): a theme
// style's fonts, fetched from the mod in chunks and checked to be one outline font of 512 KB.
// Re-port, never hand-edit. Changes: shimmed imports (`ie.ask` takes T3's ask in place of the
// session), the TrueType magic's \x01 byte escaped, one refusal's font names lowercased (copy lint).
const b = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const k = (e) => {
  let t = atob(e),
    n = new Uint8Array(t.length);
  for (let e = 0; e < t.length; e++) n[e] = t.charCodeAt(e);
  return n;
};
const oe = { surface: "desktop", component: "Theme", requestId: "theme", props: {} };
const ie = { ask: (ask, request) => ask(request) };
var rt = 8388608,
  it = ["\0\x01\0\0", "true", "OTTO"],
  at = ["sbix", "CBDT", "CBLC", "EBDT", "EBLC", "bdat", "bloc", "SVG "],
  ot = {
    10: "glyf",
    11: "loca",
    15: "EBDT",
    16: "EBLC",
    32: "CBDT",
    33: "CBLC",
    36: "SVG ",
    37: "sbix",
    40: "bdat",
    41: "bloc",
  };
function st(e) {
  if (e.length > 524288) return "it is over 524288 bytes";
  let t = new DataView(e.buffer, e.byteOffset, e.byteLength);
  try {
    let e = V(t, 0),
      n = e === "wOFF" || e === "wOF2";
    if (!it.includes(n ? V(t, 4) : e))
      return "it has to be one truetype or opentype font, as ttf, otf, woff or woff2, and not a collection";
    let r = e === "wOF2" ? lt(t) : ct(t, n),
      i = r.find(({ tag: e }) => at.includes(e));
    return i === void 0
      ? r.reduce((e, { size: t }) => e + t, 0) > rt
        ? `it unpacks to over ${rt} bytes`
        : void 0
      : `its ${i.tag.trim()} table holds pictures, and a theme's font is outlines alone`;
  } catch (e) {
    if (e instanceof RangeError) return "it isn't a whole font file";
    throw e;
  }
}
function V(e, t) {
  return String.fromCharCode(...[0, 1, 2, 3].map((n) => e.getUint8(t + n)));
}
function ct(e, t) {
  let [n, r, i] = t ? [12, 44, 20] : [4, 12, 16];
  return Array.from({ length: e.getUint16(n) }, (t, n) => ({
    tag: V(e, r + n * i),
    size: e.getUint32(r + n * i + 12),
  }));
}
function lt(e) {
  let t = [],
    n = 48;
  for (; t.length < e.getUint16(12);) {
    let r = e.getUint8(n),
      i = (r & 63) == 63,
      a = i ? V(e, n + 1) : (ot[r & 63] ?? ""),
      o = !(r >> 6) == (a === "glyf" || a === "loca"),
      s = 0;
    n += i ? 5 : 1;
    for (let t = o ? 2 : 1; t > 0; --t) {
      let t = 0,
        r = 128;
      for (; r >= 128;) {
        r = e.getUint8(n);
        t = t * 128 + (r % 128);
        n += 1;
      }
      s = Math.max(s, t);
    }
    t.push({ tag: a, size: s });
  }
  return t;
}
var H = [],
  ut = /^[0-9a-f]{64}$/,
  dt = [400, 500, 600, 700];
async function ft(e, t, n) {
  let r = async (n) => (await ie.ask(e, { ...oe, requestId: `font:${t}:${n}` }))?.props,
    i = await r(0),
    { bytes: a, of: o } = i ?? {};
  if (typeof a != "number" || typeof o != "number" || a > 524288 || o > 16) return null;
  let s = new Uint8Array(a),
    c = 0;
  for (let e = 0; e < o; e++) {
    let t = (e === 0 ? i : await r(e))?.data;
    if (n() || typeof t != "string" || t.length > 65536) return null;
    let a = k(t);
    s.set(a, c);
    c += a.length;
  }
  return c === a && st(s) === void 0 ? s : null;
}
async function pt(e, t, n) {
  let r = new Map();
  return (
    await Promise.all(
      t.slice(0, 4).map(async (t) => {
        let { family: i, weight: a, italic: o, id: s } = b(t) ? t : {};
        if (typeof i != "string" || typeof s != "string" || !ut.test(s)) return null;
        let c = r.get(i) ?? `mod-font-${crypto.randomUUID()}`;
        r.set(i, c);
        let l = await ft(e, s, n).catch(() => null);
        return (
          l && {
            family: i,
            privateName: c,
            weight: dt.includes(a) ? String(a) : "auto",
            isItalic: o === !0,
            bytes: l,
          }
        );
      }),
    )
  ).filter((e) => e !== null);
}

export { H as noThemeFonts, pt as loadThemeFonts, st as fontRefusal };
