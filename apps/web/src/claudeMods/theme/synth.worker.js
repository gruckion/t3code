// Ported from Claude Desktop 7.37095.0 (pretty/synth-worker-TzLvqlPl.js): renders a theme sound's
// cue or ambience patch to 24 kHz PCM. Keep the body as Desktop ships it; re-port, never hand-edit.
function e(e) {
  return (e.notes.length - 1) * e.step + e.attack + e.release;
}
function t(e) {
  return Math.max(...e.layers.map((e) => e.notes.length));
}
const n = 24e3,
  r = 11e3,
  i = 4096,
  a = n,
  o = { lowpass: Math.SQRT2, highpass: Math.SQRT2, bandpass: 0.6 },
  s = Math.sqrt(3) * 0.3,
  c = 0.995,
  l = Math.sqrt(1 - c ** 2),
  u = { sine: [], triangle: [], square: [], saw: [] };
function d(e) {
  let t = e | 0;
  return () => {
    t = (t + 1831565813) | 0;
    let e = Math.imul(t ^ (t >>> 15), t | 1);
    return ((e ^= e + Math.imul(e ^ (e >>> 7), e | 61)), ((e ^ (e >>> 14)) >>> 0) / 2 ** 32);
  };
}
function f(e) {
  return Math.abs(e) < 1e-15 ? 0 : e;
}
function p(e) {
  return Math.ceil(e * n);
}
function m(e, t) {
  let n = t % 2 == 1;
  switch (e) {
    case "sine":
      return Number(t === 1);
    case "saw":
      return 0.55 / t;
    case "square":
      return n ? 0.7 / t : 0;
    case "triangle":
      return n ? ((t % 4 == 1 ? 8 : -8) / Math.PI ** 2) * t ** -2 : 0;
  }
}
function h(e) {
  return Math.log2(e / 20) * 2;
}
function g(e, t) {
  let n = e === "sine" ? 0 : t,
    a = u[e][n];
  if (a === void 0) {
    let o = 20 * 2 ** (t / 2),
      s = e === "sine" ? null : g("sine", 0),
      c = s === null ? 1 : Math.max(1, Math.floor(r / o));
    a = new Float32Array(4097);
    for (let t = 1; t <= c; t++) {
      let n = m(e, t);
      for (let e = 0; n !== 0 && e <= i; e++)
        a[e] += n * (s === null ? Math.sin((2 * Math.PI * e) / i) : s[(e * t) % i]);
    }
    u[e][n] = a;
  }
  return a;
}
function _(e, t, r, a, o, s, c, l) {
  let u = s / n,
    d = (l - c) / (r - t);
  for (let n = t; n < r; n++) {
    let t = o * i,
      r = t | 0,
      s = a[r];
    e[n] += c * (s + (a[r + 1] - s) * (t - r));
    c += d;
    o += u;
    if (o >= 1) {
      --o;
    }
  }
  return o;
}
function v(e, t, n = a) {
  return t ? -Math.min(n, e) : 0;
}
function y(e, t, r, i) {
  let { length: a } = e,
    s = o[t],
    c = Number(t === "highpass"),
    l = t === "lowpass" ? 0 : s * (1 - 2 * c),
    u = Number(t === "lowpass") - c,
    d = 0,
    p = 0;
  for (let t = v(a, i); t < a; t += 16) {
    let i = (t + a) % a,
      o = Math.min(i + 16, a),
      m = Math.tan((Math.PI * r(i / a)) / n),
      h = 1 / (1 + m * (m + s)),
      g = m * h,
      _ = m * g;
    for (let n = i; n < o; n++) {
      let r = e[n],
        i = h * d + g * (r - p),
        a = p + g * d + _ * (r - p);
      d = 2 * i - d;
      p = 2 * a - p;
      if (t >= 0) {
        e[n] = c * r + l * i + u * a;
      }
    }
    d = f(d);
    p = f(p);
  }
}
function b(e, t, n, r) {
  let i = r ? 0 : a / 4,
    o = new Float32Array(t + i),
    u = o.length,
    d = new Float64Array(7);
  for (let e = 0; e < u; e++) o[e] = (n() * 2 - 1) * s;
  if (e === "white") return o.subarray(i);
  for (let t = v(u, r); t < u; t++) {
    let n = o[t < 0 ? t + u : t],
      r = 0;
    if (e === "brown") {
      d[0] = d[0] * c + n;
      r = d[0] * l;
    } else if (e === "crackle") {
      let e = (Math.abs(n) / s - 1) * 100 + 1;
      d[0] = Math.max(d[0] * 0.96, e > 0 ? 9 * e ** 4 : 0);
      r = d[1] * d[0];
      d[1] = n;
    } else {
      r =
        ((d[0] = 0.99886 * d[0] + n * 0.0555179) +
          (d[1] = 0.99332 * d[1] + n * 0.0750759) +
          (d[2] = 0.969 * d[2] + n * 0.153852) +
          (d[3] = 0.8665 * d[3] + n * 0.3104856) +
          (d[4] = 0.55 * d[4] + n * 0.5329522) +
          (d[5] = -0.7616 * d[5] - n * 0.016898) +
          d[6] +
          n * 0.5362) *
        0.33;
      d[6] = n * 0.115926;
    }
    if (t >= 0) {
      o[t] = r;
    }
  }
  return o.subarray(i);
}
const x = p(0.02),
  S = Math.exp((-2 * Math.PI * 1500) / n);
function C(e) {
  let t = 0,
    r = 0,
    i = 0;
  for (let a of e) {
    let e = [],
      o = 0,
      s = 0;
    for (let n = 0; n < a.length; n += x) {
      let i = Math.min(n + x, a.length);
      for (let e = n; e < i; e++) {
        if (!Number.isFinite(a[e])) {
          a[e] = 0;
        }
        let n = a[e];
        o = n + S * (o - n);
        let r = n + 0.6 * (n - o);
        s += r * r;
        t = Math.max(t, Math.abs(n));
      }
      o = f(o);
      let c = s - (e[e.length - 10] ?? 0);
      r = Math.max(r, c / (x * 10));
      e.push(s);
    }
    i = Math.max(i, s / n);
  }
  return { peak: t, power: r, energy: i };
}
const w = [31.7, 37.9, 43.3, 51.1, 59.3, 67.1, 73.9, 83.9],
  ee = [4.1, 6.7, 11.3, 17.9],
  T = 0.65,
  te = [5, 7, 9, 11, 6, 8, 10, 13].map((e) => e / 16),
  E = 4096,
  D = 4095;
function O(e, t, r) {
  let { length: i } = e[0],
    a = w.length,
    o = (0.45 + 0.55 * t) * (n / 1e3),
    s = t * 3,
    c = w.map((e) => e * o),
    l = c.map((e) => 0.003 ** (e / n / s)),
    u = l.reduce((e, t) => e + t ** 2, 0) / a,
    d = (0.12 + 0.25 * t) * Math.sqrt(1 - u),
    m = 1 - 0.2 * t,
    h = ee.map((e) => Math.round(e * o)),
    g = Math.round(18 * o),
    _ = new Float32Array(E * a),
    y = new Float32Array(E * h.length),
    b = new Float64Array(a),
    x = v(i, r, p(s * 2)),
    S = new Float32Array(E),
    C = w.map(() => new Float32Array(128)),
    O = new Float32Array(128),
    k = 0;
  for (let t = x; t < i; t += 128) {
    let r = Math.min(128, i - t),
      o = t - x;
    O.fill(0);
    for (let n = 0; n < r; n++) {
      let r = t + n < 0 ? t + n + i : t + n,
        a = (e[0][r] + e[1][r]) / 2;
      k = a + 0.96 * (k - a);
      S[(o + n + g) & D] = a - k + 1e-15;
    }
    k = f(k);
    for (let e = 0; e < h.length; e++) {
      let t = e * E,
        n = h[e];
      for (let e = o; e < o + r; e++) {
        let r = y[t + ((e - n) & D)],
          i = S[e & D] + T * r;
        y[t + (e & D)] = i;
        S[e & D] = r - T * i;
      }
    }
    for (let e = 0; e < a; e++) {
      let i = C[e],
        a = (2 * Math.PI * te[e]) / n,
        s = Math.sin(a * t + e),
        u = (5 * (Math.sin(a * (t + 128) + e) - s)) / 128,
        d = e * E,
        f = l[e],
        p = c[e] + 5 * s,
        m = b[e];
      for (let e = 0; e < r; e++) {
        let t = p | 0,
          n = _[d + ((o + e - t) & D)],
          r = _[d + ((o + e - t - 1) & D)];
        m += 0.8 * (n + (r - n) * (p - t) - m);
        i[e] = m * f;
        O[e] += i[e];
        p += u;
      }
      b[e] = m;
    }
    for (let n = 0; n < a; n++) {
      let i = C[n],
        s = ((n + 3) % a) * E,
        c = n & 1 ? -1 : 1,
        l = e[n & 1],
        u = n & 2 ? -d : d,
        f = n < 2 ? m : 1;
      for (let e = 0; e < r; e++) {
        let t = (o + e) & D;
        _[s + t] = c * S[t] + i[e] - (2 / a) * O[e];
      }
      for (let e = Math.max(0, -t); e < r; e++) l[t + e] = f * l[t + e] + u * i[e];
    }
  }
}
const k = { full: 0.7, peak: 0.5, rms: 0.158 },
  A = { full: 0.7, peak: 0.35, rms: 0.07 },
  j = Math.SQRT2,
  M = { short: 3, long: 2 },
  N = { noise: 250, tone: 6 },
  P = [
    [1, 0.6, 0],
    [1.0021, 0.18, 0],
    [2, 0.2, 2],
    [3.01, 0.06, 5],
    [4.16, 0.12, 8],
    [5.43, 0.04, 14],
    [6.79, 0.05, 24],
  ];
function F(e) {
  return ["white", "pink", "brown", "crackle"].includes(e.wave);
}
function I({ wave: e }) {
  return e === "saw" || e === "square" || e === "triangle" ? e : "sine";
}
function L(e) {
  return e.wave === "bell" ? P : [[1, 1, 0]];
}
function R(e) {
  return [new Float32Array(e), new Float32Array(e)];
}
function z(e) {
  let t = ((e + 1) * Math.PI) / 4;
  return [Math.cos(t), Math.sin(t)];
}
function B(e, t) {
  return t < 2 ? 1 : Math.min(1, Math.max(0, (r - e) / 3e3));
}
function V({ attack: e, release: t }) {
  return 1 - Math.min(1, e / t);
}
function H(e, t) {
  return 1 - (1 - t) ** (1 + 2 * V(e));
}
function U(e, t, n) {
  let r = new Float32Array(n),
    i = I(e);
  for (let [a, o, s] of L(e)) {
    let c = 0,
      l = 0;
    for (let u = 0; u < n; u += 16) {
      let d = Math.min(u + 16, n),
        f = e.glide && H(e, u / n),
        p = t * 2 ** ((e.glide / 12) * f),
        m = Math.min(1e4, Math.max(20, p)) * a,
        v = o * B(m, a) * Math.exp((-s * d) / n),
        y = u === 0 ? v : l,
        b = h(m),
        x = Math.floor(b) + 1,
        S = i === "sine" || !e.glide ? 0 : b + 1 - x;
      if (((l = v), m < 11e3)) {
        let [e, t] = [y * S, v * S];
        if (S > 0) {
          let n = g(i, x + 1);
          _(r, u, d, n, c, m, e, t);
        }
        let n = g(i, x),
          [a, o] = [y - e, v - t];
        c = _(r, u, d, n, c, m, a, o);
      }
    }
  }
  return r;
}
function W(e, t, n, r, i) {
  let a = b(e.wave, t, n, i),
    o = b(e.wave, t, n, i),
    s = (Math.PI / 4) * (1 - 0.8 * r),
    [c, l] = [Math.cos(s), Math.sin(s)];
  for (let e = 0; e < t; e++) {
    let t = a[e];
    a[e] = c * t + l * o[e];
    o[e] = c * o[e] + l * t;
  }
  return [a, o];
}
function G(e, t) {
  return 1 - (e.tremolo?.depth ?? 0) * Math.sin(Math.PI * t) ** 2;
}
function K(e, t, r, i, a) {
  let { attack: o, release: s } = r,
    c = p(o),
    l = c + p(s),
    u = F(r) ? W(r, l, a, Math.min(1, o + s), !1) : [U(r, i, l)],
    d = 2 + 3.5 * V(r),
    f = Math.exp(-d),
    m = Math.exp(-d / (l - 1 - c)),
    [h, g] = z(r.pan),
    _ = (r.tremolo?.hz ?? 0) / n,
    [v, b = v] = u,
    x = 1;
  if (r.filter !== null) {
    let { type: e, hz: t, to: n } = r.filter,
      i = (e) => t * (n / t) ** H(r, e);
    u.forEach((t) => y(t, e, i, !1));
  }
  for (let n = 0; n < l; n++) {
    let i = n / c,
      a = i * i * (3 - 2 * i);
    if (n >= c) {
      a = Math.max(0, (x - f) / (1 - f));
      x *= m;
    }
    a *= r.gain;
    if (_ > 0) {
      a *= G(r, n * _);
    }
    e[0][t + n] += v[n] * a * h;
    e[1][t + n] += b[n] * a * g;
  }
}
function q(e, t, n) {
  return (e.forEach((e) => y(e, "highpass", () => 30, n)), t > 0 && O(e, t, n), e);
}
function J(t, r, i) {
  let a = p(Math.max(...t.map(e))) + 2,
    o = p(Math.max(0.03, r * 3)),
    s = R(a + o);
  for (let e of t)
    e.notes.forEach((t, r) => {
      if (t > 0) {
        let a = Math.floor(r * e.step * n);
        K(s, a, e, t, i);
      }
    });
  q(s, r, !1);
  for (let e = 0; e < o / 2; e++) {
    let t = Math.sin((Math.PI * e) / o) ** 2;
    s[0][a + o - 1 - e] *= t;
    s[1][a + o - 1 - e] *= t;
  }
  return s;
}
function Y(e) {
  return Math.max(1, Math.round(e * 16)) / 16;
}
function X(e, t, n) {
  let [r, i] = R(t),
    a = new Float32Array(t);
  for (let o of e.notes.filter((e) => e > 0)) {
    let s = g(I(e), Math.floor(h(o)) + 1);
    for (let [c, l, u] of L(e)) {
      let e = Y(o * c),
        d = (l * B(e, c)) / (1 + u / 4),
        f = () => Y(e * 0.002 * (0.5 + n())),
        p = c === 1 ? d * 0.35 : 0,
        m = [
          [a, e, d],
          [r, e - f(), p],
          [i, e + f(), p],
        ];
      for (let [e, r, i] of m) {
        if (i > 0) {
          _(e, 0, t, s, n(), r, i, i);
        }
      }
    }
  }
  for (let e = 0; e < t; e++) {
    r[e] += a[e];
    i[e] += a[e];
  }
  return [r, i];
}
function Z(e, t, n) {
  let r = p(16),
    i = R(r);
  for (let t of e) {
    let e = F(t) ? W(t, r, n, 1, !0) : X(t, r, n),
      a = Y(t.tremolo?.hz ?? 0) * 16,
      o = n(),
      s = n();
    z(t.pan).forEach((n, c) => {
      let l = e[c],
        u = s - c * 0.06;
      if (t.filter !== null) {
        let { type: e, hz: n, to: r } = t.filter;
        y(l, e, (e) => n * (r / n) ** (Math.sin(Math.PI * (e + o)) ** 2), !0);
      }
      for (let e = 0; e < r; e++) {
        let o = t.tremolo === null ? 1 : G(t, u + (a * e) / r);
        i[c][e] += l[e] * t.gain * n * o;
      }
    });
  }
  return q(i, t, !0);
}
function ne(t, n, r) {
  let i = { ...t, pan: 0 },
    a = M[e(t) > 1 ? "long" : "short"],
    o = F(t) ? Array.from({ length: a }, () => i) : t.notes.map((e) => ({ ...i, notes: [e] })),
    s = t.step > 0 ? [i] : o,
    c = s.filter((e) => e.notes.some((e) => e > 0));
  return {
    takes: c.map((e) => J([e], n, r)),
    perSecond: (t.scatter * c.length) / s.length,
    pan: t.pan,
    cents: N[F(t) ? "noise" : "tone"],
  };
}
function re({ layers: e, reverb: n }, r) {
  let i = t({ layers: e, reverb: n });
  return Array.from({ length: i }, (t, a) =>
    J(
      e.map((e) => {
        let t = (a + 0.5) / i,
          n = e.notes[Math.floor(t * e.notes.length)];
        return { ...e, notes: [n] };
      }),
      n,
      r,
    ),
  );
}
function ie({ takes: e, loop: t, scatters: n }) {
  let r = [...e, ...(t === null ? [] : [t])].map(C),
    i = n.map(({ takes: e, perSecond: t, cents: n }) => {
      let r = e.map(C),
        i = t * (n === N.tone ? 4 : 2);
      return {
        peak: j * Math.max(0, ...r.map((e) => e.peak)),
        power: j ** 2 * Math.max(0, ...r.map((e) => e.power)),
        thick: i * Math.max(0, ...r.map((e) => e.energy)),
      };
    }),
    a = i.reduce((e, t) => e + t.thick, 0),
    o = Math.max(0, ...r.map((e) => e.power)),
    s = Math.max(0, ...r.map((e) => e.peak));
  return [
    Math.hypot(s, 3 * Math.sqrt(a)) + Math.max(0, ...i.map((e) => e.peak)),
    o + a + Math.max(0, ...i.map((e) => e.power)),
  ];
}
function Q(e) {
  return [...e.takes, ...(e.loop === null ? [] : [e.loop]), ...e.scatters.flatMap((e) => e.takes)];
}
function ae(e, t) {
  let { layers: n, reverb: r } = t,
    i = d(1),
    a = n.filter((e) => e.scatter === 0),
    o =
      e === "ambience"
        ? {
            takes: [],
            loop: a.length > 0 ? Z(a, r, i) : null,
            scatters: n
              .filter((e) => e.scatter > 0)
              .map((e) => ne(e, r, i))
              .filter((e) => e.takes.length > 0),
          }
        : {
            takes: e === "click" ? re(t, i) : [J(n, r, i)],
            loop: null,
            scatters: [],
          },
    s = e === "ambience" ? A : k,
    [c, l] = ie(o),
    u = e === "click" ? j : 1,
    f = Math.min(s.full, s.peak / (u * c), s.rms / (u * Math.sqrt(l)));
  for (let e of Q(o).flat()) for (let t = 0; t < e.length; t++) e[t] *= f;
  return o;
}
self.addEventListener("message", (e) => {
  let t = ae(e.data.kind, e.data.patch);
  self.postMessage(
    t,
    Q(t).flatMap((e) => e.map((e) => e.buffer)),
  );
});
