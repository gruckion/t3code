// Ported from Claude Desktop 7.37095.0 (pretty/shader-worker.js, shipped as shader-worker-CpGrjSiy.js).
// Keep the body as Desktop ships it so shaders compile to the same GLSL; re-port, never hand-edit.
// Only changes: the message loop is `createBackdropEngine` (worker or page), the GPU probe makes
// its canvas with `probeCanvas`, and `compileShaderIr` exports the compiler. Types: the .d.ts.
const e = { width: 64, height: 40, left: 0, top: 0, cols: 64, rows: 40 },
  t = Uint8ClampedArray.from({ length: 1024 }, (e, t) => (t % 4 == 3 ? 255 : t >> 2)),
  n = 2560,
  r = Float64Array.from({ length: 256 }, (e, t) => {
    let n = t / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
function i(e) {
  return {
    extremes: new Float64Array(n).fill(NaN),
    isExtremeRed: new Uint8Array(n),
    moves: new Int8Array(n),
    otherEnds: new Float64Array(n),
    reads: new Float64Array(n * 13).fill(-1 / 0),
    times: Float64Array.from({ length: n * 7 }, (t, n) => (n % 7 ? -1 / 0 : e)),
  };
}
function a(e) {
  return { general: i(e), red: i(e) };
}
function o(e, t) {
  return Math.max(e + 666.6666666666666, t + 1e3) - 10;
}
function s(e, t) {
  return Math.abs(t - e) >= 0.1 && Math.min(e, t) < 0.8;
}
function c(e, t, n, r) {
  return Math.abs(t - e) > 20 && n + r > 0;
}
function l(e, t, n) {
  let r = Math.min(n, e.extremes[t], e.otherEnds[t]),
    i = Math.max(n, e.extremes[t], e.otherEnds[t]),
    a = n - r > i - n;
  e.extremes[t] = a ? r : i;
  e.otherEnds[t] = a ? i : r;
}
function u(e, t, n, r, i, a) {
  if (e.moves[t] === 0 && n !== e.extremes[t]) {
    l(e, t, n);
  }
  let o = e.extremes[t],
    s = n > o ? 1 : -1;
  if (Number.isNaN(o) || s === e.moves[t]) {
    e.extremes[t] = e.otherEnds[t] = n;
    e.isExtremeRed[t] = r;
  } else if (a(o, n, e.isExtremeRed[t], r)) {
    e.extremes[t] = n;
    e.isExtremeRed[t] = r;
    let a = t * 7;
    e.times.copyWithin(a + 1, a, a + 7 - 1);
    let o = t * 13;
    e.reads.copyWithin(o + 1, o, o + 13 - 1);
    e.times[a] = e.reads[o] = i;
    e.moves[t] = s;
  } else {
    if (r) {
      e.isExtremeRed[t] = 1;
    }
  }
}
function d(e, t, n, r) {
  let i = Math.max(1, Math.min(Math.floor(n / 3), Math.round((e * n) / t)));
  return Math.round((i * r) / n);
}
function f(e, t, n, { cols: r, rows: i }, a, o) {
  let s = r + 1,
    c = a * o * 0.25;
  for (let l = 0; l < i; l++)
    for (let i = 0; i < r; i++) {
      let u = (l + 1) * s + i + 1;
      if (
        ((n[u] = +(t < e[l * r + i]) + n[u - 1] + n[u - s] - n[u - s - 1]),
        l + 1 >= o && i + 1 >= a)
      ) {
        let e = u - o * s;
        if (n[u] - n[u - a] - n[e] + n[e - a] > c) return !0;
      }
    }
  return !1;
}
function p(e, t, n, i, a) {
  for (let o of e) {
    let e = o * 4,
      l = r[i[n[e] * 4]],
      d = r[i[n[e + 1] * 4 + 1]],
      f = r[i[n[e + 2] * 4 + 2]],
      p = l + d + f;
    u(t.general, o, 0.2126 * l + 0.7152 * d + 0.0722 * f, 0, a, s);
    u(t.red, o, Math.max(0, (l - d - f) * 320), +(p > 0 && l / p >= 0.8), a, c);
  }
}
const m = ["extremes", "otherEnds", "isExtremeRed", "moves"];
function h(r = -1 / 0) {
  let i = [],
    o = new Float64Array(n),
    s = new Int32Array(2665),
    c = Uint16Array.from(o.keys()),
    l = [],
    u = [],
    [h, g, _] = [NaN, -1 / 0, !1],
    v = (e, t, n, r) => {
      let i = r < g ? t : e;
      m.forEach((e, r) => (_ ? t[e].set(n[r]) : n[r].set(i[e])));
      if (_ && h >= g) {
        t.reads.set(e.reads);
      }
      for (let e = 0; _ && e < t.reads.length; e += 13) {
        if (t.reads[e] === h) {
          t.reads.copyWithin(e, e + 1, e + 13);
        }
      }
    };
  return {
    hold: () => {
      _ = !0;
    },
    count: (y, b, x, S, C) => {
      l.forEach(({ general: e, red: t }, n) => {
        v(i[n + 1].general, e, u[n][0], b);
        v(i[n + 1].red, t, u[n][1], b);
      });
      g = _ ? b + 2925 : g;
      [h, _] = [b, !1];
      let w = c.subarray(0, b < g ? n : 0);
      [t, ...C].forEach((e, t) => {
        i[t] ??= a(r);
        p(c, i[t], y, e, b);
      });
      C.forEach((e, t) => {
        let n = (l[t] ??= a(r));
        u[t] ??= [n.general, n.red].map((e) => m.map((t) => e[t].slice()));
        p(w, n, y, e, b);
      });
      o.fill(-1 / 0);
      i.slice(0, C.length + 1).forEach(({ general: e, red: t }) => {
        for (let n of c) {
          let r = n * 7 + 7 - 1;
          o[n] = Math.max(o[n], e.times[r] + 975, t.times[r] + 975);
        }
      });
      let T = w.filter((e) => {
        let t = e * 13 + 5 - 1,
          { general: n, red: r } = i[0];
        return b - Math.max(n.reads[t], r.reads[t]) >= 975;
      });
      return (
        l.slice(0, C.length).forEach(({ general: e, red: t }) => {
          for (let n of T) {
            let r = n * 13 + 7 - 1;
            o[n] = Math.max(o[n], e.reads[r] + 975, t.reads[r] + 975);
          }
        }),
        f(o, b, s, e, d(341, x, 64, 64), d(256, S, 40, 40))
      );
    },
  };
}
function g(e, t) {
  return t?.aborted
    ? Promise.reject(_(t))
    : new Promise((n, r) => {
        let i = () => {
            clearTimeout(a);
            r(_(t));
          },
          a = setTimeout(() => {
            t?.removeEventListener("abort", i);
            n();
          }, e);
        t?.addEventListener("abort", i, { once: !0 });
      });
}
function _(e) {
  return e.reason ?? new DOMException("sleep aborted", "AbortError");
}
const v = 1e3,
  y = 0.04,
  b = 2 ** Math.ceil(Math.log2(32)),
  x = b - 1,
  S = 0.5,
  C = 0.2,
  [w, T] = [25, 29],
  E = T + 1;
function ee(e) {
  let t = r[e & 255],
    n = r[(e >> 8) & 255],
    i = r[(e >> 16) & 255];
  return (
    Math.round((0.2126 * t + 0.7152 * n + 0.0722 * i) * 255) |
    (t > 0 && t >= 0.8 * (t + n + i) ? 256 : 0) |
    (Math.round(Math.max(0, t - n - i) * 127) << 9)
  );
}
function te(e, t) {
  return s((e & 255) / 255, (t & 255) / 255);
}
function ne(e, t) {
  return c(((e >> 9) * 320) / 127, ((t >> 9) * 320) / 127, e & 256, t & 256);
}
function re(e) {
  return Math.round(r[e & 255] * 255) | (Math.round(r[(e >> 16) & 255] * 127) << 9);
}
function ie(e, t) {
  return Math.abs((e & 255) - (t & 255)) >= C * 255;
}
function ae(e, t) {
  return Math.abs((e >> 9) - (t >> 9)) >= C * 127;
}
function oe(e, t) {
  return ie(e, t) || ae(e, t);
}
function se(e, t, n, r, i) {
  let a = Math.abs(e - n) - i;
  return a <= 0 || ((n - t) * (r - n) > 0 && a <= Math.min(Math.abs(n - t), Math.abs(r - n)) * 1);
}
function D(e = -1 / 0, t = 240, n = 150, r = !1, i = -1, a = 0) {
  let s = t * n,
    c = Math.ceil(t / 3),
    l = Math.ceil(n / 3),
    u = c * l,
    d = {
      back: 0,
      lag: 0,
      backSix: 0,
      share: 0,
      beats: 0,
      past: 0,
      isQuick: !1,
    },
    f = new Uint32Array(s),
    p = new Uint16Array(s),
    m = new Uint16Array(s),
    h = new Uint16Array(s * b),
    g = new Uint16Array(s * b),
    _ = new Float64Array(b).fill(-1 / 0),
    C = new Uint16Array(s * 4),
    D = new Int8Array(s * 4),
    O = new Uint16Array(s * 2),
    k = new Float64Array(s * 4 * 6).fill(-1 / 0),
    A = new Float64Array(u * 4 * 2 * 7).fill(-1 / 0),
    j = new Int32Array(s),
    M = new Float64Array(s * +r).fill(-1 / 0),
    N = new Uint8Array(s),
    P = new Uint32Array(s),
    F = a > 0,
    I = new Uint8Array(s),
    L = new Uint8Array(u * (E + 21 * F)),
    ce = new Uint8Array(E),
    le = new Int32Array((c + 1) * (l + 1)),
    [R, ue, de, z] = [0, 0, 0, 0],
    [B, fe, V] = [-1 / 0, -1 / 0, -1 / 0];
  function pe(e, t, n) {
    let r = C[e] & n,
      i = O[e >> 1] & n,
      a = Math.min(t, r, i),
      o = Math.max(t, r, i),
      s = t - a > o - t;
    C[e] += (s ? a : o) - r;
    O[e >> 1] += (s ? o : a) - i;
  }
  function me(e, t, n, i, a = h) {
    if (D[e] === 0 && (t ^ C[e]) & n) {
      pe(e, t & n, n);
    }
    let o = (t & n) > (C[e] & n) ? 1 : -1,
      s = o !== D[e] && i(C[e], t),
      c = Math.floor(e / 4) * b,
      l = r && D[e] === 0 && (R <= 3 || ((a[c + ((R - 1) & x)] ^ C[e]) & n) !== 0),
      u = l && (R > b || ((a[c + 1] ^ C[e]) & n) === 0);
    return (
      s || o === D[e]
        ? ((C[e] = t | (s || o < 0 ? 0 : C[e] & 256)), (D[e] = o))
        : (C[e] |= t & 256),
      s && l && (k[e * 6] -= 333.3333333333333),
      s && !u
    );
  }
  function H(e, t, n, r = h) {
    let i = r[t + ((R - n) & x)];
    if (i === e) return !0;
    let a = r[t + ((R - n - 1) & x)],
      o = r[t + ((R - n + 1) & x)];
    return (
      se(e & 255, a & 255, i & 255, o & 255, y * 255) && se(e >> 9, a >> 9, i >> 9, o >> 9, y * 127)
    );
  }
  function he(e) {
    let [t, n] = [e * b, N[e]],
      r = t + ((R - n) & x),
      [i, a] = [p[e], m[e]],
      [o, s] = [h[r], g[r]],
      c = 0;
    for (let e = n * 2; e <= 20; e++) {
      if (H(i, t, e) && H(o, t, n + e) && H(s, t, n + e, g) && H(a, t, e, g)) {
        c |= 1 << e;
      }
    }
    P[e] = c;
  }
  function U(e, t, n) {
    L[n * u + t]++;
    ce[n] = 1;
    if (I[e]) {
      L[(E + n) * u + t]++;
    }
  }
  function ge(e, t, n) {
    let r = e * b,
      [i, a] = [p[e], m[e]],
      o = R - j[e] + N[e],
      s = o > 10 ? 0 : P[e] & -(1 << (o * 2));
    for (let o = (R - j[e] + 1) * 2; o < n * 2 + 2 && o <= 20; o++) {
      let n = o >> 1,
        c = h[r + ((R - n) & x)],
        l = g[r + ((R - n) & x)];
      if (
        (c !== i || l !== a) &&
        H(i, r, o) &&
        H(c, r, n + o) &&
        (te(c, i) || ne(c, i) || (oe(l, a) && H(a, r, o, g) && H(l, r, n + o, g)))
      ) {
        U(e, t, o);
        s &= ~(1 << o);
      }
    }
    for (; s; s &= s - 1) {
      let o = 31 - Math.clz32(s & -s);
      if (o < n * 2 + 2 && H(i, r, o) && H(a, r, o, g)) {
        U(e, t, o);
      }
    }
  }
  function _e(e, t, n, i) {
    let s = (e * 4 + t) * 6,
      c = k[s + 6 - 1];
    if (
      (r && (M[e] = Math.max(M[e], o(-1 / 0, c))),
      z - k[s + 1] < 325 && i < (r ? o(k[s + 6 - 3], c) : c + 975))
    )
      for (
        j[e] = R, I[e] = +(i - k[s + 6 - 2] < a), N[e] = 1;
        N[e] <= 10 && _[(R - N[e] - +r) & x] > k[s];
      )
        N[e]++;
    for (let e = s + 6 - 1; e > s; e--) k[e] = k[e - 1];
    k[s] = z;
    L[(21 + t) * u + n]++;
    ce[21 + t] = 1;
  }
  function ve(e, t, n) {
    let i = (e * 2 + +n) * 7,
      a = 1;
    if (!n || A[i] <= de) {
      A.copyWithin(i + 1, i, i + 6);
    }
    A[i] = z;
    let s = n && t - fe < v * 3 ? 995 : 975;
    for (; a <= 6 && t - A[i + a] < s;) a++;
    d.beats = Math.max(d.beats, a);
    B = Math.max(B, r ? o(A[i + 6 - 2], A[i + 6]) : A[i + 6] + s);
    let c = A[i + 1];
    if (!n && t - c < 75 && c !== V) {
      fe = t + 75;
    }
  }
  return {
    last: d,
    count: (n, a, o, l, y) => {
      let oe = new Uint32Array(n.buffer, n.byteOffset, s),
        se = ue !== R,
        D = 0;
      for (
        R === 0 &&
          ((V = a + e),
          k.forEach((e, t) => {
            if (t % 6 == 0 && (i >> ((t / 6) % 4)) & 1) {
              k[t] = V;
            }
          }),
          A.forEach((e, t) => r || t % 14 || (A[t] = V))),
          z = r && R > 0 ? _[R & x] : a,
          _[++R & x] = a,
          L.fill(0),
          ce.fill(0);
        D < 10 && a - _[(R - (D + 1) * 3) & x] < 500;
      )
        D++;
      for (let e = 0; e < l; e++)
        for (let n = 0; n < o; n++) {
          let i = e * t + n,
            o = Math.floor(e / 3) * c + Math.floor(n / 3);
          if (oe[i] !== f[i]) {
            let e = (p[i] = ee(oe[i])),
              t = re(oe[i]),
              n = t ^ m[i],
              r = i * 4;
            if (f[i] === 0) {
              C[r] = C[r + 1] = O[i * 2] = e;
              C[r + 2] = C[r + 3] = t;
              O[i * 2 + 1] = t;
            }
            f[i] = oe[i];
            m[i] = t;
            if (me(r, e, 255, te)) {
              _e(i, 0, o, a);
            }
            if (me(r + 1, e, -512, ne)) {
              _e(i, 1, o, a);
            }
            if (n & 255 && me(r + 2, t, 255, ie, g)) {
              _e(i, 2, o, a);
            }
            if (n & -512 && me(r + 3, t, -512, ae, g)) {
              _e(i, 3, o, a);
            }
          }
          for (let e = 0; se && e < 4; e++) {
            let t = k[(i * 4 + e) * 6];
            L[(w + e) * u + o] += +(t > de && t !== V);
          }
          if (r && a < M[i]) {
            L[T * u + o]++;
          }
          h[i * b + (R & x)] = p[i];
          g[i * b + (R & x)] = m[i];
          if (j[i] === R) {
            he(i);
          }
          if (R - j[i] < D) {
            ge(i, o, D);
          }
        }
      let [N, P] = [Math.ceil(o / 3), Math.ceil(l / 3)],
        I = Math.min(N, Math.round(341 / y / 3)),
        pe = Math.min(P, Math.round(256 / y / 3)),
        H = c + 1,
        U = (e, t) => {
          let n = 0;
          for (let r = 1; r <= P; r++) {
            let i = 0;
            for (let s = 1; s <= N; s++) {
              let d = r * H + s,
                f = (r - 1) * c + s - 1;
              if (((i += L[e * u + f]), (le[d] = i + le[d - H]), r >= pe && s >= I)) {
                let i = d - pe * H,
                  c =
                    (le[d] - le[d - I] - le[i] + le[i - I]) /
                    (Math.min(o, s * 3) - (s - I) * 3) /
                    (Math.min(l, r * 3) - (r - pe) * 3);
                n = Math.max(n, c);
                if (t !== void 0 && c > S) {
                  ve(f * 4 + ((e - 21) % 4), a, t);
                }
              }
            }
          }
          return n;
        };
      d.back = d.lag = d.backSix = d.beats = d.share = 0;
      d.past = r ? U(T) : 0;
      for (let e = 21; e < w; e++) d.share = Math.max(d.share, ce[e] ? U(e, !1) : 0);
      for (let e = 2; e < 21; e++) {
        let t = ce[e] ? U(e) : 0;
        if (t > d.back) {
          [d.back, d.lag] = [t, e / 2];
        }
        if (F && t > 0.21) {
          d.backSix = Math.max(d.backSix, U(E + e));
        }
      }
      if ((d.back > 0.25 && (B = a + v), !r && a >= Math.max(B, fe) && (se || d.share > S)))
        for (let e = 0; e < 4; e++) U((se ? w : 21) + e, !0);
      return ((d.isQuick = a >= B && a < fe), a < B || d.isQuick);
    },
    show: () => {
      ue = R;
      de = _[R & x];
    },
  };
}
const O = {
    passes: 24,
    stepsAProgram: 16384,
    steps: 65536,
    unrolled: 262144,
    unrolledInAll: 1048576,
    handedInAll: 262144,
    handedAProgram: 4096,
    turns: 64,
    depth: 64,
    carried: 64,
    vertices: 65536,
    bytes: 16e7,
    sourceBytes: 131072,
    bits: 16384,
    packedBytes: 65536,
    jsonChars: 524288,
    values: 8,
    pointers: 4,
    rows: 256,
    cover: 8,
    repeat: 24,
    side: 2048,
    scale: 2,
    textures: 16,
  },
  k = 0xde0b6b000000000,
  A = Math.fround(1e-18),
  j = Math.fround(1e-30),
  M = 2 ** -126,
  N = 65504,
  P = 2 ** -23,
  F = 2 ** -21,
  I = Math.fround(2 * Math.PI),
  L = 1e6,
  ce = 65536,
  le = 2 ** 20,
  R = 2 ** 31 - 1,
  ue = [1512, 945],
  de = 16384,
  z = 4096,
  B = [0.5, 2],
  fe = [
    { ops: 15e7, bytes: 2e7 },
    { ops: 12e8, bytes: 6e7 },
  ],
  V = fe[0].ops / fe[0].bytes,
  pe = 25e4,
  me = 36e3,
  H = pt(`add sub mul: 2 1
div: 2 4
neg abs sign floor trunc fract: 1 1
sqrt sin cos exp log: 1 4
tanh: 1 12
min max step: 2 1
mod quot: 2 6
rem: 2 8
pow: 2 9
atan: 2 20
mix clamp: 3 1
smoothstep: 3 9
dx dy fwidth: 1 1
lt le eq and or xor shl shr ushr: 2 1
not toInt signed unsigned: 1 1
select: 3 1
dot: 2 1
length normalize: 1 1
input value int pointer swizzle vector at sample size row if loop: 0 0`),
  [he, U, ge, _e, ve, ye, be, xe, Se, Ce] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [we, Te, Ee, De, Oe, ke, Ae, je, Me, Ne, Pe, Fe] = [
    10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
  ],
  [Ie, Le, Re, ze, Be, Ve, He, Ue, We, Ge] = [22, 23, 24, 25, 26, 27, 29, 30, 31, 32],
  [Ke, qe, Je, Ye, Xe, Ze, Qe, $e, et, tt] = [33, 34, 35, 36, 37, 38, 39, 40, 41, 42],
  [nt, rt, it, at] = [43, 44, 45, 46],
  ot = new Map(
    `time 1 pcs: clamp(iTime, 0., 1e8)
dt 1 pcs: clamp(iTimeDelta, 0., 1.)
frame 1 pcs: float(max(iFrame, 0))
fresh 5 pcs: iFresh
turn 1 pcs: float(clamp(iRepeat, 0, TURNS))
still 1 pcs: clamp(iStill, 0., 1.)
size 2 pcs: S
res 2 pcs: R
px 1 pcs: (S.x / R.x)
composer 4 pcs: clamp(iComposer, -4., 5.)
pointerCount 1 pcs: float(clamp(iPointerCount, 0, 4))
pixel 2 cs: P
uv 2 cs: min(P / R, 1.)
point 2 cs: (min(P / R, 1.) * S)
cell 2 cs: floor(P)
vertex 1 p: float(gl_VertexID)
instance 1 p: float(gl_InstanceID)
coord 2 s: clamp(fin(vec2(gl_PointCoord.x, 1. - gl_PointCoord.y)), 0., 1.)
a 4 s: a
b 4 s: b`
      .split(
        `
`,
      )
      .map((e) => {
        let [t = "", n, r = "", ...i] = e.split(/:? /);
        return [t, { type: Number(n), stages: r, glsl: i.join(" ") }];
      }),
  ),
  st = ["time", "dt", "frame", "fresh", "pointerCount"],
  ct = new Map([
    ["buffer", "kind scale size float filter wrap repeat once color"],
    ["table", "kind lanes isInt data"],
    ["picture", "kind color"],
    ["shapes", "kind into count instances cover draw blend clear place color"],
  ]),
  lt = new Map([
    ["float", [16, 32]],
    ["filter", ["linear", "nearest", "mipmap"]],
    ["wrap", ["clamp", "repeat"]],
    ["draw", ["triangles", "strip", "points", "lines"]],
    ["blend", ["over", "add"]],
    ["once", [!0, !1]],
    ["clear", [!0, !1]],
    ["isInt", [!0, !1]],
  ]),
  ut = ["", "float", "vec2", "vec3", "vec4", "bool", "int"],
  W = "this is not a well-formed shader",
  dt = `a branch or loop changes more than ${O.carried} values`;
var ft = class extends Error {
  constructor(e, t = {}) {
    super(e);
    this.at = t;
  }
};
function G(e, t, n) {
  if (!e) throw new ft(t, n);
}
function pt(e) {
  let t = e
    .split(
      `
`,
    )
    .flatMap((e) => {
      let [t = "", n = ""] = e.split(": "),
        [r = 0, i = 0] = n.split(" ").map(Number);
      return t.split(" ").map((e) => ({ name: e, arity: r, ops: i }));
    });
  return new Map(t.map((e, t) => [e.name, { ...e, code: t }]));
}
function mt(e) {
  return e > 4 ? 1 : e;
}
function K(e, t, n) {
  return Number.isInteger(e) && Number(e) >= t && Number(e) <= n;
}
function ht(e, t) {
  return Array.isArray(e) && e.length <= t;
}
function gt(e) {
  return Object.getPrototypeOf(e ?? 0) === Object.prototype;
}
function _t(e) {
  let t = typeof e == "number" ? Math.fround(e) : NaN;
  return (G(Math.abs(t) <= k, "a number is not finite, or is past 1e18"), Math.abs(t) < M ? 0 : t);
}
function vt(e) {
  for (let t = 1; t < 9; t++) {
    let n = Number(e.toPrecision(t));
    if (Math.fround(n) === e) return n;
  }
  return e;
}
function yt(e) {
  let [t = "", n] = vt(Math.abs(e)).toExponential().split("e"),
    r = t.replace(".", "").length * Math.log2(10) + 2 * Math.log2(Math.abs(Number(n)) + 1) + 2;
  return Math.min(32, Math.ceil(r));
}
function bt(e) {
  let t = Array.isArray(e)
    ? e.map(bt)
    : gt(e)
      ? Object.entries(e).flatMap(([e, t]) => (t === void 0 ? [] : e.length + 3 + bt(t)))
      : void 0;
  return t
    ? t.reduce((e, t) => e + t + 1, t.length > 0 ? 1 : 2)
    : String(e).length + (typeof e == "string" ? 2 : 0);
}
function xt(e) {
  let t = new Int32Array(65536).fill(-1),
    n = 0;
  for (let r = 0; r < e.length;) {
    let i = 0;
    for (let t = r; t < r + 4; t++) i = Math.imul(i ^ e.charCodeAt(t), 2654435761);
    let a = t[i >>> 16] ?? -1,
      o = 0;
    for (
      t[i >>> 16] = r;
      a >= 0 && o < 258 && r + o < e.length && e.charCodeAt(a + o) === e.charCodeAt(r + o);
    )
      o++;
    n += o < 4 ? 1 : 3;
    r += o < 4 ? 1 : o;
  }
  return n;
}
function St(e, t) {
  let { code: n = 1 / 0, arity: r } = H.get(e) ?? {},
    [i = 0, a = i, o = i] = t,
    s = Math.max(...t),
    c = t.every((e) => e === i);
  if (!(n > at || t.length !== r))
    return n === nt
      ? i === 5 && a === o
        ? a
        : void 0
      : n === Ue || n === We || n === Ge
        ? c && (i === 1 || i === 6)
          ? 5
          : void 0
        : n === Ke || n === qe || n === Je || n === Qe
          ? c && i >= 5
            ? i
            : void 0
          : n === Ye || n === Xe || n === Ze
            ? c && i === 6
              ? 6
              : void 0
            : n === $e
              ? i === 1
                ? 6
                : void 0
              : n === et || n === tt
                ? i === 6
                  ? 1
                  : void 0
                : n === rt || n === it
                  ? c && i <= 4
                    ? 1
                    : void 0
                  : n <= ge && c && i === 6
                    ? 6
                    : s <= 4 && t.every((e) => e === 1 || e === s)
                      ? s
                      : void 0;
}
function Ct(e, t) {
  return { lo: [e, e, e, e], hi: [t, t, t, t] };
}
function wt(e) {
  let t = e?.float === 32 ? k : N;
  return e?.float === void 0 ? Ct(0, 1) : Ct(-t, t);
}
var Tt = class {
  constructor(e, t) {
    this.pool = e;
    this.values = t;
    this.types = [1];
    this.passes = [];
    this.text = [];
    this.ints = new Set();
    this.valuesRead = new Set();
    this.scope = [];
    this.makers = [];
    this.bits = 0;
    this.steps = 0;
    this.types.push(...Array(e).fill(1));
  }
  number(e) {
    let t = _t(e);
    return ((this.bits += yt(t)), this.text.push(vt(t)), t);
  }
  pass(e, t) {
    let n = { pass: t },
      { kind: r, size: i, data: a = [], isInt: o } = e,
      s = (typeof r == "string" && ct.get(r)?.split(" ")) || [],
      { side: c, vertices: l, repeat: u, scale: d, cover: f, rows: p } = O;
    for (let [t, r] of Object.entries(e)) {
      let e = lt.get(t);
      G(s.includes(t), W, n);
      G(e?.includes(r) !== !1, `${t} is one of ${e?.join(", ")}`, n);
      this.text.push(t, e ? String(r) : "");
    }
    let m = (t, r, i) => {
        let a = e[t] ?? i;
        return (G(K(a, 1, r), `${t} is a whole number, 1 to ${r}`, n), t in e ? this.number(a) : a);
      },
      h = (t, r) => {
        let i = t in e ? this.number(e[t]) : void 0;
        return (G(i === void 0 || (i > 0 && i <= r), `${t} is above 0 and at most ${r}`, n), i);
      },
      [g, _] = ht(i, 2) ? i : [],
      v = m("lanes", 4, r === "table" ? void 0 : 4);
    G(typeof r == "string" && s.length > 0, W, n);
    G(
      i === void 0 || (K(g, 1, c) && K(_, 1, c) && !("scale" in e)),
      `size is two whole numbers, 1 to ${c}, and takes no scale beside it`,
      n,
    );
    G(
      ht(a, p * v) && a.length % v === 0 && a.length > 0 == (r === "table"),
      `a table holds 1 to ${p} rows of the same width`,
      n,
    );
    G(
      r !== "shapes" || "cover" in e,
      `shapes needs a cover: how many windows the draw may cover, up to ${f}`,
      n,
    );
    G(r !== "shapes" || (s.every((t) => t in e) && K(e.into, -1, O.passes)), W, n);
    let y = Array.from(a, (e) => (o === !0 ? this.int(e) : this.number(e))),
      b = [0, 1, 2, 3].map((e) => (e < v && y.length > 0 ? y.filter((t, n) => n % v === e) : [0]));
    this.bits += o === !0 ? y.reduce(Et, 0) : 0;
    this.passes.push({
      kind: r,
      scale: h("scale", d),
      size:
        r === "table"
          ? [y.length / v, o === !0 ? 2 : 1]
          : i === void 0
            ? void 0
            : [this.number(g), this.number(_)],
      float: r === "table" || e.float === 32 ? 32 : e.float === 16 ? 16 : void 0,
      filter: Dt(e.filter, ["linear", "nearest", "mipmap"]),
      wrap: Dt(e.wrap, ["clamp", "repeat"]),
      repeat: m("repeat", u, 1),
      once: e.once === !0,
      lanes: v,
      isInt: o === !0,
      isWhole: y.every(Number.isInteger),
      data: y,
      into: r === "shapes" ? this.number(e.into) : t,
      count: m("count", l, 1),
      instances: m("instances", l, 1),
      cover: h("cover", f) ?? 0,
      draw: Dt(e.draw, ["strip", "points", "lines"]) ?? "triangles",
      blend: e.blend === "add" ? "add" : "over",
      clear: e.clear === !0,
      isDrawnInto: !1,
      held: {
        lo: b.map((e) => Math.min(...e)),
        hi: b.map((e) => Math.max(...e)),
      },
    });
  }
  int(e) {
    return (G(K(e, -R - 1, R), "an int is past 32 bits"), this.text.push(e), e | 0);
  }
  program(e, t, n) {
    let r = {
      pass: t,
      stage: n,
      body: { nodes: [], out: [], ranAt: 0 },
      steps: 0,
      unrolled: 0,
      handed: 0,
      written: 0,
      inputs: new Set(),
      textures: new Set(),
      bounds: [],
    };
    return (
      (this.scope = []),
      (r.body = this.block(e, r, 0, 1)),
      G(
        r.body.out.map((e) => this.types[e]).join() === (n === "place" ? "5,2,1,4,4" : "4"),
        n === "place" ? W : "a pass gives a vec4",
        { pass: t },
      ),
      G(r.textures.size <= O.textures, `a pass reads at most ${O.textures} textures`, { pass: t }),
      r
    );
  }
  block(e, t, n, r) {
    let { stepsAProgram: i, carried: a } = O,
      [o, s] = ht(e, 2) ? e : [],
      c = this.scope.length,
      l = { ...kt(t), step: Math.max(0, t.steps - 1) };
    G(Array.isArray(o) && Array.isArray(s), W, l);
    G(n <= O.depth, `branches and loops nest more than ${O.depth} deep`, l);
    G(s.length <= a, dt, l);
    G(o.length <= i, Ot(i, "inlined"), l);
    this.text.push("[");
    let u = {
      nodes: Array.from(o, (e) => this.step(e, t, n, r)),
      out: this.operands(s, l),
      ranAt: 0,
    };
    return ((this.scope.length = c), this.text.push("]"), u);
  }
  operands(e, t) {
    return Array.from(e, (e) => {
      let { scope: n, pool: r } = this;
      return (G(K(e, 1 - r, n.length), W, t), this.text.push(e), e > 0 ? n[n.length - e] : 1 - e);
    });
  }
  slots(e, t) {
    let n = this.types.length;
    return (
      G(n + e.length <= O.handedInAll, "branches and loops hand on too many values in all", t),
      e.forEach((e, t) => {
        this.types.push(e);
        this.scope.push(n + t);
      }),
      n
    );
  }
  copied(e, t, n) {
    let r = new Set(),
      i = (e, t) => {
        let i = [e],
          a = !1;
        for (let e = i.pop(); e !== void 0; e = i.pop()) {
          let [o, s] = [e >> 2, e & 3],
            c = o < n || r.has(e) ? void 0 : this.makers[o],
            [l, u] = c?.blocks ?? [];
          if ((r.add(e), !c || c.op === "int" || c.op === "size")) a ||= e !== t;
          else if (l) {
            let e = o - c.slot,
              t = u ? [l.out[e], u.out[e]] : [c.args[e]];
            i.push(...t.map((e) => e * 4 + s));
          } else {
            if (c.op === "vector") {
              i.push(c.lanes[s % c.lanes.length]);
            } else {
              if (c.op === "swizzle") {
                i.push(c.args[0] * 4 + c.lanes[s]);
              }
            }
          }
        }
        return a;
      };
    return e.out.map((e, n) =>
      [0, 1, 2, 3].slice(0, mt(this.types[e])).reduce((r, a) => r + +i(e * 4 + a, t[n] * 4 + a), 0),
    );
  }
  copiedByArms([e, t], n) {
    let r = this.copied(t, e.out, n);
    return this.copied(e, t.out, n).reduce((e, t, n) => e + Math.min(t, r[n]), 0);
  }
  copiedByTurn({ blocks: [e], args: t, inner: n }) {
    let r = t.map((e, t) => n + 1 + t);
    return this.copied(e, r, n).reduce((e, t) => e + t, 0);
  }
  step(e, t, n, r) {
    let i = { ...kt(t), step: t.steps++ },
      { stepsAProgram: a, steps: o, unrolled: s, turns: c, carried: l } = O;
    G(ht(e, 6), W, i);
    let [u, ...d] = e,
      [f, p, m] = d,
      h = typeof u == "string" ? H.get(u) : void 0,
      g = this.passes[t.pass],
      _ = K(f, 0, 99) ? this.passes[f] : void 0;
    G(typeof u == "string" && h, W, i);
    G(t.steps <= a, Ot(a, "inlined"), i);
    G(++this.steps <= o, Ot(o, "in all its passes"), i);
    this.text.push(u);
    let v = {
        op: u,
        code: h.code,
        type: 0,
        slot: 0,
        args: [],
        input: "",
        number: 0,
        lanes: [],
        blocks: [],
        count: 1,
        inner: 0,
        step: i.step,
        ops: 0,
        guards: 0,
        isExact: !0,
        bound: 0,
        isEven: !0,
        may: 0,
      },
      y = (e, ...t) => {
        v.args = this.operands(d.slice(e, e + t.length), i);
        v.number = e > 0 ? Number(f) : 0;
        this.text.push(v.number);
        G(
          `${v.args.map((e) => this.types[e])}` == `${t}`,
          `${u} is given a value of the wrong width`,
          i,
        );
      },
      b = 1;
    switch (u) {
      case "input": {
        let e = typeof f == "string" ? ot.get(f) : void 0,
          n = g.kind === "shapes",
          r = t.stage === "place" ? "p" : n ? "s" : "c";
        G(typeof f == "string" && e, W, i);
        G(e.stages.includes(r), `${f} has no value here`, i);
        G(f !== "coord" || g.draw === "points", "coord works only with draw: 'points'", i);
        t.inputs.add(f);
        this.text.push(f);
        v.input = f;
        v.type = e.type;
        v.ops = mt(e.type) * (e.stages === "s" ? 2 : 1);
        break;
      }
      case "value":
        G(K(f, 0, this.values - 1), W, i);
        y(1);
        this.valuesRead.add(f);
        t.inputs.add("value");
        v.type = v.ops = 1;
        break;
      case "int":
        v.number = this.int(f);
        v.type = 6;
        this.ints.add(v.number);
        break;
      case "pointer":
        G(K(f, 0, 1), W, i);
        y(1, 1);
        t.inputs.add("pointer");
        [v.type, v.ops, b] = [4, 10, 2];
        break;
      case "swizzle": {
        v.args = this.operands([f], i);
        let e = this.types[v.args[0]];
        v.lanes = d.slice(1).map((t) => (G(e <= 4 && K(t, 0, e - 1), W, i), t));
        G(K(v.lanes.length, 1, 4), W, i);
        this.text.push(...v.lanes);
        [v.type, b] = [v.lanes.length, d.length];
        break;
      }
      case "vector": {
        v.args = this.operands(d.slice(1), i);
        let e = v.args.map((e) => this.types[e]),
          t = e.reduce((e, t) => e + t, 0);
        G(
          K(f, 2, 4) && e.every((e) => e <= 4) && (t === f || t === 1),
          "the parts of a vector do not add up to its width",
          i,
        );
        this.text.push(f);
        v.lanes = v.args.flatMap((t, n) => [0, 1, 2, 3].slice(0, e[n]).map((e) => t * 4 + e));
        [v.type, b] = [f, d.length];
        break;
      }
      case "at":
      case "size":
      case "sample":
        G(_?.kind === "buffer" || (f === -1 && u === "sample"), W, i);
        y(1, ...(u === "at" ? [2] : u === "size" ? [] : [2, 1]));
        t.textures.add(v.number);
        [v.type, b] = [u === "size" ? 2 : 4, v.args.length + 1];
        break;
      case "row":
        G(_?.kind === "table" && (!_.isInt || K(m, 0, _.lanes - 1)), W, i);
        y(1, 1);
        t.textures.add(v.number);
        v.lanes = _.isInt ? [Number(m)] : [];
        this.text.push(...v.lanes);
        [v.type, b] = _.isInt ? [6, 3] : [_.lanes, 2];
        break;
      case "if": {
        let e = this.types.length;
        y(0, 5);
        v.blocks = [p, m].map((e) => this.block(e, t, n + 1, r));
        [v.ops, b] = [1 + this.copiedByArms(v.blocks, e), 3];
        break;
      }
      case "loop": {
        G(K(f, 1, c), `a loop runs at most ${c} turns`, i);
        G(Array.isArray(p), W, i);
        G(p.length <= l, dt, i);
        v.args = this.operands(p, i);
        v.number = f;
        this.text.push(f);
        let e = this.scope.length;
        v.inner = this.slots([1, ...v.args.map((e) => this.types[e])], i);
        v.blocks = [this.block(m, t, n + 1, r * f)];
        this.scope.length = e;
        t.unrolled += r * f;
        t.handed += r * f * v.args.length;
        [v.ops, b] = [(2 + this.copiedByTurn(v)) * f, 3];
        break;
      }
      default: {
        v.args = this.operands(d, i);
        let e = v.args.map((e) => this.types[e]);
        v.type = St(u, e) ?? 0;
        G(v.type, `${u} is given values of the wrong width`, i);
        G(
          t.stage === "color" || v.code < Ve || v.code > He,
          `${u} works on pixels, not vertices`,
          i,
        );
        v.ops =
          Math.max(...[v.type, ...e].map(mt)) *
            (v.code === ge && v.type === 6 ? 4 : v.code === at ? 2 : h.ops) +
          (v.code >= it ? 4 : 0);
        b = d.length;
      }
    }
    let [x, S] = v.blocks.map((e) => e.out.map((e) => this.types[e])),
      C = u === "loop" ? v.args.map((e) => this.types[e]) : S;
    return (
      G(d.length === b, W, i),
      G(`${x}` == `${C}`, W, i),
      (v.count = x?.length ?? 1),
      (v.slot = this.slots(x ?? [v.type], i)),
      (this.makers.length = this.types.length),
      this.makers.fill(v, v.slot),
      (t.unrolled += r),
      (t.handed += x ? r * v.count : 0),
      (t.written += x?.length ?? +(u === "select")),
      G(
        t.written <= O.handedAProgram,
        `the branches, loops and picks here set more than ${O.handedAProgram} values once every call is inlined: call less, or move repeated work into a for loop`,
        i,
      ),
      G(t.unrolled <= s, Ot(s, "unrolled"), i),
      v
    );
  }
};
function Et(e, t) {
  return e + 33 - Math.clz32(t < 0 ? ~t : t);
}
function Dt(e, t) {
  return t.find((t) => t === e);
}
function Ot(e, t) {
  return `this is over ${e} steps ${t}: call less, or loop fewer turns`;
}
function kt({ pass: e, stage: t }) {
  return { pass: e, stage: t };
}
function At(e, t) {
  let n = (n) => n + Math.ceil((e - n) / I) * I <= t,
    r = 5e-4 + Math.max(-e, t) * 1e-6,
    [i, a] = [Math.sin(e), Math.sin(t)];
  return [
    n(-Math.PI / 2) ? -1 : Math.max(-1, Math.min(i, a) - r),
    n(Math.PI / 2) ? 1 : Math.min(1, Math.max(i, a) + r),
  ];
}
function q(e, t) {
  return e > 0 ? e : t < 0 ? -t : 0;
}
function jt(e, t, n, r, i) {
  return (i <= 1 ? e : t) * (1 - i) + (i >= 0 ? n : r) * i;
}
function Mt(e) {
  return Math.min(Math.max(e, 0), 1);
}
function Nt(e, [t, n]) {
  let { size: r, scale: i = 1 } = e ?? {},
    a = (e) => Math.max(1, Math.min(z, Math.round(e * i)));
  return r ? [r[0], r[1], !1] : [a(t), a(n), e?.scale === void 0];
}
function Pt(e) {
  return (e?.float ?? 8) / 2;
}
var Ft = class {
  constructor(e) {
    this.shader = e;
    this.needs = new Map();
    this.roots = 0;
    this.logStep = new Int32Array();
    this.logOps = new Float64Array();
    this.logged = 0;
    this.scene = { isStart: !0, turn: [0, 0], cut: [0, 1, 0, 1] };
    this.ops = 0;
    this.bytes = 0;
    this.waits = 0;
    this.saving = [0, 0, 0];
    this.textures = 0;
    this.again = new Map();
    this.clusters = new Map();
    this.split = 0;
    this.here = 0;
    this.q0 = 0;
    this.q1 = 0;
    this.round = 0;
    this.serial = 0;
    this.work = 0;
    let t = e.types.length * 4;
    this.lo = new Float64Array(t);
    this.hi = new Float64Array(t);
    this.spread = new Float64Array(t);
    this.whole = new Uint8Array(t);
    this.root = new Float64Array(t);
    this.rootSpread = new Float64Array(t);
    this.off0 = new Float64Array(t);
    this.off1 = new Float64Array(t);
    this.marks = new Uint16Array(e.types.length);
    this.isRerun = e.passes.reduce((e, { place: t }) => e + (t?.unrolled ?? 0), 0) <= O.unrolled;
    e.pool.forEach((e, t) => this.set(t * 4 + 4, e, e, 0, Number.isInteger(e)));
  }
  run(e, t) {
    let { passes: n } = this.shader;
    this.pass = n[e.pass];
    this.target = this.pass?.kind === "picture" ? void 0 : n[this.pass?.into ?? -1];
    this.scene = t;
    this.ops = this.bytes = this.waits = this.textures = this.logged = 0;
    this.saving = [0, 0, 0];
    this.again = new Map();
    this.clusters.clear();
    this.serial++;
    this.work += e.steps / 8;
    if (this.logStep.length < e.unrolled * 2) {
      this.logStep = new Int32Array(e.unrolled * 2);
      this.logOps = new Float64Array(e.unrolled * 2);
    }
    this.body(e.body);
    let r = new Float32Array(this.round > 0 ? 0 : e.steps);
    for (let e = 0; e < this.logged && this.round === 0; e++) r[this.logStep[e]] += this.logOps[e];
    let i = this.ops + this.waits,
      { ops: a, bytes: o, saving: s, textures: c, again: l } = this;
    return {
      ops: a,
      bytes: o,
      serial: i,
      saving: s,
      textures: c,
      again: l,
      byStep: r,
    };
  }
  rangeAt(e) {
    return {
      lo: [...this.lo.subarray(e * 4, e * 4 + 4)],
      hi: [...this.hi.subarray(e * 4, e * 4 + 4)],
    };
  }
  showing(e) {
    let [t = 0] = e.body.out,
      n = new Map(),
      r = (e) =>
        e.nodes.forEach((e) => {
          for (let t = 0; t < e.count; t++) n.set(e.slot + t, e);
          e.blocks.forEach((t) => e.op === "if" && r(t));
        });
    return (
      this.isRerun &&
        this.lo[t * 4] !== this.hi[t * 4] &&
        (r(e.body), this.need(n, t, 1, 1), this.run(e, this.scene), this.needs.clear()),
      this.hi[t * 4] === 1
    );
  }
  need(e, t, n, r) {
    let i = e.get(t),
      [a = 0, o = 0, s = 0] = i?.args ?? [],
      { lo: c, hi: l } = this,
      u = (e) => c[e * 4] <= r && l[e * 4] >= n;
    if (!i || this.needs.has(t) || this.needs.size > 256) return;
    this.needs.set(t, [n, r]);
    let { code: d, blocks: f } = i,
      p = this.shader.types[a] === 5;
    if (d === Qe && p) this.need(e, a, 1 - n, 1 - n);
    else if ((d === Ke || d === qe) && p) {
      let t = n === +(d === Ke);
      for (let [r, s] of [i.args, [o, a]]) {
        if (t || !u(s)) {
          this.need(e, r, n, n);
        }
      }
    } else if (d === nt || f.length > 1) {
      let [c, l] =
        d === nt ? [o, s] : f.map((e) => (e.ranAt === this.serial ? e.out[t - i.slot] : -1));
      if (u(c) !== u(l)) {
        this.need(e, a, +u(c), +u(c));
        this.need(e, u(c) ? c : l, n, r);
      }
    } else if (d === Ge && n === 1) {
      this.need(e, a, c[o * 4] - M, l[o * 4] + M);
      this.need(e, o, c[a * 4] - M, l[a * 4] + M);
    } else if (d === Ue || d === We) {
      let [t, r] = n === 1 ? [a, o] : [o, a],
        [i, s] = [l[r * 4], c[t * 4]],
        u = (e) => ((d === Ue) == (n === 1) ? Math.abs(e) * 2 ** -40 + 2 ** -160 : -M);
      this.need(e, t, -1 / 0, i - u(i));
      this.need(e, r, s + u(s), 1 / 0);
    }
  }
  narrow(e) {
    let [t = -1 / 0, n = 1 / 0] = this.needs.get(e) ?? [],
      r = e * 4,
      i = this.whole[r] === 1,
      a = Math.max(this.lo[r], i ? Math.ceil(t) : t),
      o = Math.min(this.hi[r], i ? Math.floor(n) : n);
    if (a <= o) {
      this.set(r, a, o, this.spread[r], i);
    }
  }
  set(e, t, n, r, i) {
    if (
      ((this.lo[e] = t),
      (this.hi[e] = n),
      (this.spread[e] = r > 0 ? Math.min(r, n - t) : 0),
      (this.whole[e] = +!!i),
      (this.root[e] = ++this.roots),
      (this.rootSpread[e] = this.spread[e]),
      (this.off0[e] = this.off1[e] = 0),
      this.round === 2)
    ) {
      let { hull: r } = this.shader;
      r.lo[e] = Math.min(r.lo[e], t);
      r.hi[e] = Math.max(r.hi[e], n);
    }
  }
  guard(e, t = 1) {
    if (e && this.round > 0) {
      this.node.guards |= t;
    }
  }
  spend(e, t, n) {
    this.ops += t;
    this.bytes += n;
    this.logStep[this.logged] = e.step;
    this.logOps[this.logged++] = t + n * V;
  }
  tie(e, t, n, r) {
    let i = this.rootSpread[t];
    this.root[e] = this.root[t];
    this.rootSpread[e] = i;
    this.off0[e] = n;
    this.off1[e] = r;
    this.spread[e] = Math.min(this.spread[e], i + r - n);
  }
  tieBetween(e, t, n, r) {
    let { root: i, off0: a, off1: o } = this;
    if (i[t] === i[n]) {
      let i = Math.min(a[t], a[n]) - r;
      this.tie(e, t, i, Math.max(o[t], o[n]) + r);
    }
  }
  save(e, t) {
    this.saving[0] += e & 6 ? t : 0;
    this.saving[1] += e & 2 ? t : 0;
    this.saving[2] += e & 4 ? t : 0;
  }
  copy(e, t) {
    this.join(e, t, t, !1);
  }
  join(e, t, n, r) {
    for (let i = mt(this.shader.types[e]) - 1; i >= 0; i--) {
      let a = t * 4 + i,
        o = n * 4 + i,
        { lo: s, hi: c, spread: l, whole: u } = this;
      this.set(
        e * 4 + i,
        Math.min(s[a], s[o]),
        Math.max(c[a], c[o]),
        r ? 1 / 0 : Math.max(l[a], l[o]),
        u[a] === 1 && u[o] === 1,
      );
      this.tieBetween(e * 4 + i, a, o, 0);
    }
    this.marks[e] = this.marks[t] | this.marks[n];
  }
  body(e) {
    e.ranAt = this.serial;
    this.work += e.nodes.length + e.out.length;
    for (let t of e.nodes) {
      if (t.blocks.length > 0) {
        this.block(t);
        continue;
      }
      let e = 0;
      this.node = t;
      this.here = t.slot * 4;
      for (let n of t.args) e |= this.marks[n];
      if (((this.marks[t.slot] = t.code > nt ? It(e) * 585 : e), t.code > at)) this.other();
      else if (t.code >= nt) this.whole4();
      else if (t.type === 6 || t.type === 5) this.exact();
      else for (let e = 0; e < t.type; e++, this.here++) this.lane(t, e);
      if (this.needs.size > 0) {
        this.narrow(t.slot);
      }
      let n = (t.guards & 1) + (t.guards >> 1);
      this.spend(t, t.ops + n * 2 * mt(t.type), 0);
    }
  }
  block(e) {
    let [t, n] = e.blocks,
      { slot: r, inner: i, args: a } = e;
    if ((this.spend(e, e.ops, 0), t && !n)) {
      a.forEach((e, t) => this.copy(r + t, e));
      for (let n = 0; n < e.number; n++) {
        this.set(i * 4, n, n, 0, !0);
        a.forEach((e, t) => this.copy(i + 1 + t, r + t));
        this.body(t);
        t.out.forEach((e, t) => this.copy(r + t, e));
      }
      return;
    }
    let o = a[0],
      s = !!this.hi[o * 4] | (this.lo[o * 4] ? 0 : 2),
      c = this.round > 0 ? s : s & e.may || e.may,
      l = this.spread[o * 4] > 0,
      u = c === 1 ? t : c === 2 ? n : void 0;
    if (((e.may |= this.round > 0 ? c : 0), u)) {
      this.body(u);
      u.out.forEach((e, t) => this.copy(r + t, e));
    } else if (t && n) {
      let { ops: e, bytes: i, waits: a, logged: s } = this;
      this.split += +!!l;
      this.body(t);
      let [c, u] = [this.ops - e, this.bytes - i],
        d = this.waits - a,
        f = this.logged;
      this.body(n);
      this.split -= +!!l;
      let p = this.ops - e - c,
        m = this.bytes - i - u,
        h = c + u * V >= p + m * V;
      if (l) {
        this.save(this.marks[o], h ? c + u * V : p + m * V);
      } else {
        this.ops = e + Math.max(c, p);
        this.bytes = i + Math.max(u, m);
        this.waits = Math.max(a + d, this.waits - d);
        this.logStep.copyWithin(s, h ? s : f, this.logged);
        this.logOps.copyWithin(s, h ? s : f, this.logged);
        this.logged = h ? f : s + this.logged - f;
      }
      t.out.forEach((e, t) => this.join(r + t, e, n.out[t], l));
    }
    for (let t = 0; t < e.count; t++) {
      this.marks[r + t] |= this.marks[o];
      if (this.needs.size > 0) {
        this.narrow(r + t);
      }
    }
  }
  put(e, t, n, r = !1, i = 0) {
    let a = i === P,
      o = a && Math.fround(e) === e ? e : e - Math.abs(e) * i,
      s = a && Math.fround(t) === t ? t : t + Math.abs(t) * i;
    o = o > 0 && o < M ? 0 : r ? Math.ceil(o) : o;
    s = s < 0 && s > -M ? 0 : r ? Math.floor(s) : s;
    if (o < -0xde0b6b000000000 || s > k) {
      this.guard(!0, 2);
      o = Math.min(Math.max(o, -0xde0b6b000000000), k);
      s = Math.min(Math.max(s, -0xde0b6b000000000), k);
    }
    this.set(this.here, o, s, n > 0 ? n + 2 * i * Math.max(-o, s) + M : 0, r);
  }
  divide(e, t, n, r) {
    let i = n >= A || r <= -A,
      a = Math.max(n, A),
      o = Math.min(r, -A),
      s = Math.min(n, -A),
      c = r >= -M ? a : s,
      l = r >= -M ? Math.max(r, A) : o,
      u = Math.min(e / c, e / l, t / c, t / l),
      d = Math.max(e / c, e / l, t / c, t / l);
    if (!i && n < 0) {
      u = Math.min(u, e / s, e / o, t / s, t / o);
      d = Math.max(d, e / s, e / o, t / s, t / o);
    }
    this.q0 = u - Math.abs(u) * F;
    this.q1 = d + Math.abs(d) * F;
  }
  at(e, t, n) {
    let r = e.args[t] ?? 0;
    return r * 4 + (this.shader.types[r] === 1 ? 0 : n);
  }
  lane(e, t) {
    let { lo: n, hi: r, spread: i, whole: a, off0: o, off1: s } = this,
      { code: c } = e,
      l = this.at(e, 0, t),
      u = this.at(e, 1, t),
      d = n[l],
      f = r[l],
      p = n[u],
      m = r[u],
      h = i[l],
      g = i[u],
      _ = a[l] === 1 && (a[u] === 1 || e.args.length < 2),
      v = Math.max(-d, f),
      y = Math.max(-p, m);
    switch (c) {
      case he:
      case U: {
        let e = c === he ? p : -m,
          t = c === he ? m : -p,
          n = this.here,
          r = (v + y) * P;
        this.put(d + e, f + t, h + g, _, P);
        if ((t - e) * 16 <= f - d) {
          this.tie(n, l, o[l] + e - r, s[l] + t + r);
        } else {
          if (c === he && (f - d) * 16 <= t - e) {
            this.tie(n, u, o[u] + d - r, s[u] + f + r);
          }
        }
        return;
      }
      case ge:
        return this.put(
          l === u ? q(d, f) ** 2 : Math.min(d * p, d * m, f * p, f * m),
          Math.max(d * p, d * m, f * p, f * m),
          v * g + y * h + (h + g > 0 ? M : 0),
          _,
          P,
        );
      case _e: {
        let e = q(p, m);
        this.guard(e < A);
        this.divide(d, f, p, m);
        let t = e < A ? 1 / 0 : h / e + (v * g) / e / e;
        return this.put(this.q0, this.q1, h + g && t);
      }
      case ve:
        return this.put(-f, -d, h, _);
      case ye:
        return this.put(q(d, f), v, h, _);
      case be:
        return this.put(
          Math.sign(d < M ? Math.min(d, 0) : d),
          Math.sign(f > -M ? Math.max(f, 0) : f),
          h && 2,
          !0,
        );
      case xe:
        return this.put(Math.floor(d), Math.floor(f < 0 && f > -M ? 0 : f), h && h + 1, !0);
      case Se:
        return this.put(Math.trunc(d), Math.trunc(f), h && h + 1, !0);
      case Ce: {
        let e = Math.floor(d),
          t = e === Math.floor(f) && (f < -M || d >= 0);
        return _
          ? this.put(0, 0, 0, !0)
          : t
            ? this.put(d - e, f - e, h, !1, P)
            : this.put(0, 1, h && 1);
      }
      case we: {
        let [e, t] = [Math.sqrt(Math.max(d, 0)), Math.sqrt(Math.max(f, 0))];
        return (
          this.guard(d < 0),
          this.put(d < M ? 0 : e, t, h && Math.min(Math.sqrt(h), h / (2 * e)), !1, F)
        );
      }
      case Te:
      case Ee: {
        let e = c === Ee ? Math.PI / 2 : 0,
          [t, n] = At(d + e, f + e);
        return (this.guard(v > L), this.put(t, n, h && h + v * 1e-6, !1, F));
      }
      case De: {
        let e = Math.exp(Math.min(f, 41));
        return (
          this.guard(f > 41),
          this.put(Math.exp(Math.min(d, 41)), e, h && h * e + M, !1, (2 + Math.min(v, 90)) * F)
        );
      }
      case Oe: {
        let e = Math.max(d, j);
        return (
          this.guard(d < j),
          this.put(Math.log(e) - 1e-6, Math.log(Math.max(f, j)) + 1e-6, h / e, !1, F)
        );
      }
      case ke:
        return (
          this.guard(v > 15),
          this.put(Math.max(-1, Math.tanh(d) - 1e-4), Math.min(1, Math.tanh(f) + 1e-4), h, !1, F)
        );
      case Ae:
        return this.put(Math.min(d, p), Math.min(f, m), Math.max(h, g), _);
      case je:
        return this.put(Math.max(d, p), Math.max(f, m), Math.max(h, g), _);
      case Me:
        return this.put(+(p >= f), m < d - M ? 0 : 1, h + g && 1, !0);
      case Ne:
      case Pe:
      case Fe:
        return this.remainder(e, l, u);
      case Ie: {
        let e = Math.log2(Math.max(d, j)) - 2 ** -20,
          t = Math.log2(Math.max(f, j)) + 2 ** -20,
          n = Math.min(59, e * p, e * m, t * p, t * m),
          r = Math.max(e * p, e * m, t * p, t * m),
          i = 2 ** Math.min(r, 59),
          a = d < j;
        this.guard(d < 0 || (a && p <= 0) || r > 59);
        let o = i * (g * Math.max(-e, t) + y * (h / Math.max(d, j) + 2 ** -19));
        return this.put(
          a && m > 0 ? 0 : 2 ** n,
          i,
          h + g && o + M,
          !1,
          (4 + Math.min(130, Math.max(-n, r))) * F,
        );
      }
      case Le: {
        let e = Math.max(q(d, f), q(p, m)),
          t = p >= A;
        return (
          this.guard(e < A),
          this.divide(d, f, p, m),
          this.put(
            (t ? Math.atan(this.q0) : d >= A ? 0 : -Math.PI) - 0.001,
            (t ? Math.atan(this.q1) : f <= -A ? 0 : Math.PI) + 0.001,
            h + g && (t || q(d, f) >= A ? (h + g) / e : 7),
          )
        );
      }
      case Re:
      case ze:
      case Be:
        return this.ofThree(e, t, l, u);
      case et:
        return this.put(d, f, h, !0, P);
      case tt:
        return d < 0 && f >= 0
          ? this.put(0, 2 ** 32, h && 1 / 0, !0)
          : this.put(d >>> 0, f >>> 0, h, !0, P);
      default: {
        let t = Math.min(k, h && (f - d) * (c === He ? 2 : 1) * (1 + F));
        e.bound = this.round === 1 ? Math.max(e.bound, Math.fround(t * (1 + F))) : e.bound;
        this.guard(this.split > 0 || t >= k);
        let n = this.split > 0 || (e.guards & 1) > 0,
          r =
            this.round === 0 && this.pass?.place !== void 0 && (It(this.marks[e.slot]) & 6) > 0
              ? this.shader.hull.hi[this.here]
              : t,
          i = n ? (this.round === 1 ? k : e.bound) : r;
        return this.put(c === He ? 0 : -i, i, 2 * i);
      }
    }
  }
  remainder(e, t, n) {
    let r = this.lo[t],
      i = this.hi[t],
      a = this.lo[n],
      o = this.hi[n],
      s = this.spread[t],
      c = this.spread[n],
      l = this.whole[t] === 1 && this.whole[n] === 1,
      u = Math.max(-r, i),
      d = q(a, o),
      f = e.code === Ne,
      p = l && Math.max(u, -a, o) <= le;
    e.isExact &&= this.round !== 1 || p;
    let m = e.isExact || this.round === 1 ? 0.5 : 0,
      h = e.isExact && this.round !== 1 ? 1 : 0,
      g = m * Math.sign(f ? a : r),
      _ = m * Math.sign(f ? o : i);
    this.guard(d < A);
    this.divide(r + (h ? g : Math.min(g, 0)), i + (h ? _ : Math.max(_, 0)), a, o);
    let v = f ? Math.floor(this.q0) : Math.trunc(this.q0),
      y = f ? Math.floor(this.q1 < 0 && this.q1 > -M ? 0 : this.q1) : Math.trunc(this.q1);
    if (e.code === Pe) {
      let e = d < A ? 1 / 0 : s / d + (u * c) / d / d + 1;
      return this.put(v, y, s + c && e, !0);
    }
    let b = Math.max(0, Math.max(-a, o) - h),
      x = f ? Math.min(0, o < 0 ? a + h : a) : Math.max(Math.min(r, 0), -b),
      S = f ? Math.max(0, a > 0 ? o - h : o) : Math.min(Math.max(i, 0), b),
      C = v === y && a === o && d >= A;
    if (C) {
      let e = h ? 0 : (u + Math.abs(v * a)) * F;
      x = Math.min(Math.max(x, r - v * a - e), S);
      S = Math.max(Math.min(S, i - v * a + e), x);
    } else {
      if (f && r >= 0 && a > 0) {
        S = Math.min(S, i);
      }
    }
    let w = C ? s + u * F : 1 / 0;
    this.put(x, S, s + c && w, l);
  }
  ofThree(e, t, n, r) {
    let i = this.at(e, 2, t),
      a = this.lo[n],
      o = this.hi[n],
      s = this.lo[r],
      c = this.hi[r],
      l = this.lo[i],
      u = this.hi[i],
      d = this.spread[n],
      f = this.spread[r],
      p = this.spread[i],
      m = d + f + p;
    if (e.code === ze) {
      let e = this.whole[n] + this.whole[r] + this.whole[i] === 3;
      return this.put(
        Math.min(Math.max(a, s), l),
        Math.min(Math.max(o, c), u),
        Math.max(d, f, p),
        e,
      );
    }
    if (e.code === Re) {
      let e = Math.max(-l, u),
        t = Math.max(-a, o) + Math.max(-s, c),
        i = t && t * (1 + e) * F + 2 * M,
        h = l >= 0 && u <= 1,
        g = Math.min(jt(a, o, s, c, l), jt(a, o, s, c, u)) - i,
        _ = Math.max(jt(o, a, c, s, l), jt(o, a, c, s, u)) + i;
      return (
        this.put(
          h && a >= 0 && s >= 0 ? Math.max(g, 0) : g,
          h && o <= 0 && c <= 0 ? Math.min(_, 0) : _,
          m && d * (1 + e) + f * e + p * Math.max(c - a, o - s) + i + M,
        ),
        h ? this.tieBetween(this.here, n, r, i) : void 0
      );
    }
    let h = s - o - Math.abs(s - o) * P,
      g = c - a + Math.abs(c - a) * P,
      _ = q(h, g);
    this.guard(_ < A);
    this.divide(l - o, u - a, h, g);
    let v = Mt(this.q0 - Math.abs(this.q0) * F),
      y = Mt(this.q1 + Math.abs(this.q1) * F),
      b = Math.max(o - l, u - a),
      x = (p + d) / _ + (b * (d + f)) / _ / _;
    this.put(
      v === 1 ? 1 : Mt(v * v * (3 - 2 * v) - 1e-6),
      y === 0 ? 0 : Mt(y * y * (3 - 2 * y) + 1e-6),
      m && (_ < A ? 1 : 1.5 * x + 1e-6),
    );
  }
  exact() {
    let { node: e } = this,
      { code: t, type: n } = e,
      [r, i] = [this.at(e, 0, 0), this.at(e, 1, 0)],
      [a, o, s, c] = [this.lo[r], this.hi[r], this.lo[i], this.hi[i]],
      l = this.spread[r] + this.spread[i],
      u = a === o && s === c,
      d = s & 31,
      [f, p, m] = [-1 / 0, 1 / 0, 1 / 0];
    if (t === Ue || t === We || t === Ge) {
      let n = o < s - M,
        r = a > c + M;
      f = (t === Ge ? u && a === s : n || (t === We && o <= s)) ? 1 : 0;
      p = r || (t === Ge && n) || (t === Ue && a >= c) ? 0 : 1;
      let i = It(this.marks[e.slot]);
      e.may |= this.round > 0 ? !!p | (f ? 0 : 2) : 0;
      e.isEven &&= this.round === 0 || l === 0;
      if (this.round === 0 && l === 0 && (i === 1 || (i & 1 && e.isEven))) {
        [f, p] = [+(e.may === 1), e.may === 2 ? 0 : 1];
      }
    } else {
      if (t === Qe) {
        [f, p] = n === 5 ? [1 - o, 1 - a] : [~o, ~a];
        m = l;
      } else {
        if (t === $e) {
          this.guard(Math.max(-a, o) >= 2 ** 31 - 128);
          [f, p, m] = [Math.trunc(a), Math.trunc(o), l + 1];
        } else {
          if (t === he || t === U) {
            [f, p] = t === he ? [a + s, o + c] : [a - c, o - s];
            m = l;
          } else {
            if (t === ge) {
              f = Math.min(a * s, a * c, o * s, o * c);
              p = Math.max(a * s, a * c, o * s, o * c);
              m = l * Math.max(-a, o, -s, c);
            } else {
              if (t === Ke && (n === 5 || a >= 0 || s >= 0)) {
                f = n === 5 ? a & s : 0;
                p = Math.min(a >= 0 ? o : c, s >= 0 ? c : o);
              } else {
                if ((t === qe || t === Je) && a >= 0 && s >= 0) {
                  f = t === qe ? Math.max(a, s) : 0;
                  p = 2 ** (32 - Math.clz32(o | c)) - 1;
                } else {
                  if (t === Ye && s === c) {
                    [f, p, m] = [a * 2 ** d, o * 2 ** d, l * 2 ** d];
                  } else {
                    if (t === Xe || (t === Ze && a >= 0)) {
                      [f, p] = s === c ? [a >> d, o >> d] : [Math.min(a, 0), Math.max(o, 0)];
                    } else {
                      if (t === Ze && s === c && d > 0) {
                        [f, p] = [0, -1 >>> d];
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
    if (u && n === 6 && t !== $e) {
      f = p = Lt(t, a, s);
    } else {
      if (u && t === Je) {
        f = p = a ^ s;
      } else {
        if (f < -R - 1 || p > R) {
          [f, p, m] = [-R - 1, R, 1 / 0];
        }
      }
    }
    this.set(e.slot * 4, f, p, l && m, !0);
  }
  whole4() {
    let { node: e } = this,
      [t = 0, n = t, r = 0] = e.args,
      { lo: i, hi: a, spread: o } = this;
    if (e.code === nt) {
      let s = this.marks[e.slot],
        c = i[t * 4] ? n : a[t * 4] ? void 0 : r;
      this.join(e.slot, c ?? n, c ?? r, o[t * 4] > 0);
      this.marks[e.slot] = s;
      return;
    }
    let [s, c, l, u, d] = [0, 0, 0, 0, 0];
    for (let e = this.shader.types[t] - 1; e >= 0; e--) {
      let [r, f] = [t * 4 + e, n * 4 + e],
        [p, m, h, g] = [i[r], a[r], i[f], a[f]],
        _ = Math.min(p * h, p * g, m * h, m * g),
        v = Math.max(p * h, p * g, m * h, m * g),
        y = t === n ? q(p, m) ** 2 : _;
      s += y > 0 && y < M ? 0 : y;
      c += v;
      l += t === n || _ >= 0 ? 0 : Math.max(-_, v);
      u += Math.max(-p, m) * o[f] + Math.max(-h, g) * o[r];
      d += o[r] + o[f];
    }
    if (e.code === rt) {
      let e = l && (l + Math.abs(c)) * F + 4 * M;
      return this.put(s - e, c + e, d && u + M, !1, F);
    }
    let [f, p] = [Math.sqrt(s), Math.sqrt(c)];
    if (e.code === it) return this.put(f, p, d / 2, !1, F);
    this.guard(s < j);
    for (let n = 0; n < e.type; n++, this.here++) {
      let [e, r] = [i[t * 4 + n], a[t * 4 + n]],
        o = e / Math.max(e < 0 ? f : p, A),
        s = r / Math.max(r > 0 ? f : p, A);
      this.put(Math.max(o, -1), Math.min(s, 1), d && d / f, !1, 4 * F);
    }
  }
  sides(e) {
    let { window: t } = this.scene,
      [n, r, i] = Nt(e, t ?? ue),
      [a, o] = i ? B : [1, 1];
    return !t && !e?.size
      ? [1, z, 1, z]
      : [
          Math.max(1, Math.floor(n * a)),
          Math.min(z, n * o),
          Math.max(1, Math.floor(r * a)),
          Math.min(z, r * o),
        ];
  }
  rangeBounds(e, t = 0, n = !1, r = 0) {
    let { node: i } = this;
    for (let r = mt(i.type) - 1; r >= 0; r--) {
      let a = (r * 2) % e.length,
        o = typeof t == "number" ? t : t[r];
      this.set(i.slot * 4 + r, e[a], e[a + 1], o, n);
    }
    this.marks[i.slot] = r;
  }
  input() {
    let { node: e } = this,
      { window: t, isStart: n, turn: r, cut: i, a, b: o } = this.scene,
      [s, c, l, u] = i,
      [d, f, p, m] = this.sides(this.target),
      [h, g, _, v] = t ? [t[0], t[0], t[1], t[1]] : [1, de, 1, de],
      y = t ? [8 / d, 8 / p] : [1, 1],
      b = this.target?.size ? 0 : 585,
      x = this.pass?.place ? 0 : 34,
      [S, C] = [1 + F, 1 - F],
      [w, T] = [d === f ? 0.5 / d : 0, p === m ? 0.5 / p : 0],
      E = [(s + w) * C, Mt((c - w) * S), (l + T) * C, Mt((u - T) * S)],
      ee = [
        Math.max(0.5, E[0] * d),
        Math.max(0.5, Math.min(f - 0.5, E[1] * f)),
        Math.max(0.5, E[2] * p),
        Math.max(0.5, Math.min(m - 0.5, E[3] * m)),
      ];
    switch (e.input) {
      case "time":
        return this.rangeBounds([0, 1e8]);
      case "dt":
      case "still":
        return this.rangeBounds([0, 1]);
      case "frame":
        return this.rangeBounds([+!n, 2 ** 31], 0, !0);
      case "fresh":
        return this.rangeBounds([0, +!!n], 0, !0);
      case "turn":
        return this.rangeBounds(r, 0, !0);
      case "size":
        return this.rangeBounds([h, g, _, v], 0, !1, 585);
      case "res":
        return this.rangeBounds([d, f, p, m], 0, !0, b);
      case "px":
        return this.rangeBounds([(h / f) * C, (g / d) * S], 0, !1, 585);
      case "composer":
        return this.rangeBounds([-4, 5]);
      case "pointerCount":
        return this.rangeBounds([0, O.pointers], 0, !0);
      case "pixel":
        return this.rangeBounds(ee, 8, !1, x | b);
      case "cell":
        return this.rangeBounds(ee.map(Math.floor), 8, !0, x | b);
      case "uv":
        return this.rangeBounds(E, y, !1, x);
      case "point":
        return this.rangeBounds(
          [E[0] * h * C, E[1] * g * S, E[2] * _ * C, E[3] * v * S],
          [y[0] * g, y[1] * v],
          !1,
          x | 585,
        );
      case "vertex": {
        let { count: e = 1, draw: t } = this.pass ?? {},
          n = Math.min(e, c + (t === "strip" ? 2 : 0)) - 1;
        return this.rangeBounds([s, n], 48, !0, 1170);
      }
      case "instance":
        return this.rangeBounds([l, u - 1], 48, !0, 2340);
      case "coord":
        return this.rangeBounds([0, 1], 1);
      default: {
        let { lo: t, hi: n } = (e.input === "a" ? a : o) ?? Ct(0, 0);
        return this.rangeBounds(
          t.flatMap((e, t) => [e, n[t]]),
          1 / 0,
          !1,
          (this.scene.placed ?? 0) * 585,
        );
      }
    }
  }
  other() {
    let { node: e } = this,
      { lo: t, hi: n, spread: r, whole: i } = this,
      [a = 0] = e.args,
      o = this.marks[e.slot];
    switch (e.op) {
      case "input":
        return this.input();
      case "value":
        return this.rangeBounds(this.shader.values[e.number]);
      case "int":
        return this.rangeBounds([e.number, e.number], 0, !0);
      case "pointer":
        return this.rangeBounds(
          e.number ? [0, 1e6, 0, 1, 0, 1, 0, 1e6] : [-4, 5],
          r[a * 4] && 1 / 0,
        );
      case "size": {
        let t = this.shader.passes[e.number];
        return this.rangeBounds(this.sides(t), 0, !0, t?.size ? 0 : 585);
      }
      case "swizzle":
      case "vector": {
        let o = e.op === "swizzle" ? a * 4 : 0,
          s = 0;
        for (let a = 0; a < e.type; a++) {
          let c = o + e.lanes[a % e.lanes.length],
            l = e.slot * 4 + a;
          this.set(l, t[c], n[c], r[c], i[c] === 1);
          this.tieBetween(l, c, c, 0);
          s |= ((this.marks[c >> 2] >> ((c & 3) * 3)) & 7) << (a * 3);
        }
        this.marks[e.slot] = e.type > 1 ? s : s * 585;
        return;
      }
      default:
        return this.read(e, a * 4, o);
    }
  }
  cluster(e, t, n, r) {
    let { lo: i, hi: a, node: o } = this,
      [s, c] = o.op === "sample" ? [t, n] : [1, 1],
      l = [i[e] * s, a[e] * s, i[e + 1] * c, a[e + 1] * c],
      u = o.number + r / 2,
      d = this.clusters.get(u) ?? [];
    if (
      t * n * Pt(this.shader.passes[o.number]) > 524288 &&
      !d.slice(-16).some((e) => e.every((e, t) => Math.abs(e - l[t]) <= 128))
    ) {
      let [e, i] = this.again.get(o.number) ?? [0, 0],
        a = Mt((l[1] - l[0]) / t) * Mt((l[3] - l[2]) / n),
        s = d.push(l) > 1 ? r : 0;
      this.again.set(o.number, [e + s, i + s * a]);
      this.clusters.set(u, d);
    }
  }
  read(e, t, n) {
    let { lo: r, hi: i, spread: a } = this,
      o = this.shader.passes[e.number],
      [, s, , c] = this.sides(o),
      l = e.op === "sample",
      u = l ? e.args[1] * 4 : 0,
      d = e.op === "row",
      f = a[t] + (d ? 0 : a[t + 1]) + a[u],
      p =
        o?.filter === "mipmap" && o.float !== 32
          ? 2 ** -Math.min(12, Math.max(0, Math.floor(r[u])))
          : 1,
      m =
        Math.min(s, a[t] * (l ? s : 1) * p + 2) *
        Math.min(c, a[t + 1] * (l ? c : 1) * p + 2) *
        Pt(o),
      h = f === 0 ? 4 : d || m < 65536 ? 12 : m < 524288 ? 40 : 0,
      g = o?.isInt ? 2 : 1,
      _ =
        Math.min(s, (i[t] - r[t]) * (l ? s : 1) + 2) *
        Math.min(c, (i[t + 1] - r[t + 1]) * (l ? c : 1) + 2) *
        Pt(o),
      v = f > 0 || (!d && _ >= 65536);
    if (
      ((this.waits += v ? (300 - h) * g : 0),
      this.spend(e, h * g, h ? 0 : 64),
      (this.textures |= f ? 1 << (e.number + 1) : 0),
      this.round === 0 && f > 0 && h > 0 && this.cluster(t, s * p, c * p, p ** 2),
      this.save(n, h > 12 ? h - 12 : h ? 0 : 64 * V - 12),
      this.guard(l && Math.max(-r[t], i[t], -r[t + 1], i[t + 1]) > ce),
      this.guard(o?.isDrawnInto === !0 && o.float !== void 0, 2),
      !o || !d)
    ) {
      let e = o?.held ?? Ct(0, 1);
      return this.rangeBounds(
        e.lo.flatMap((t, n) => [t, e.hi[n]]),
        f && 1 / 0,
        !1,
        n & 585,
      );
    }
    let y = Math.min(Math.max(Math.floor(r[t]), 0), s - 1),
      b = Math.min(Math.max(Math.floor(i[t]), 0), s - 1),
      [x = 0] = e.lanes;
    if (b - y > 8) {
      let e = o.held.lo.flatMap((e, t) => [e, o.held.hi[t]]);
      return this.rangeBounds(e.slice(x * 2), f && 1 / 0, o.isWhole, n);
    }
    for (let t = mt(e.type) - 1; t >= 0; t--) {
      let [n, r] = [1 / 0, -1 / 0];
      for (let e = y; e <= b; e++) {
        let i = o.data[e * o.lanes + x + t];
        n = Math.min(n, i);
        r = Math.max(r, i);
      }
      this.set(e.slot * 4 + t, n, r, f && 1 / 0, o.isWhole);
    }
  }
};
function It(e) {
  return (e | (e >> 3) | (e >> 6) | (e >> 9)) & 7;
}
function Lt(e, t, n) {
  switch (e) {
    case he:
      return (t + n) | 0;
    case U:
      return (t - n) | 0;
    case ge:
      return Math.imul(t, n);
    case Ke:
      return t & n;
    case qe:
      return t | n;
    case Je:
      return t ^ n;
    case Ye:
      return t << n;
    case Xe:
      return t >> n;
    case Ze:
      return (t >>> n) | 0;
    default:
      return ~t;
  }
}
function Rt(e, t) {
  return {
    lo: e.lo.map((e, n) => Math.min(e, t.lo[n])),
    hi: e.hi.map((e, n) => Math.max(e, t.hi[n])),
  };
}
function zt(e, t, n, r) {
  let i = (e, i, a) => {
    let o = Math.fround(e + i * (Math.abs(e) * (t + F) + n)),
      s = e * i <= 0 && o * i > 0 ? 0 : o;
    return Math.min(Math.max(s, r.lo[a]), r.hi[a]);
  };
  return {
    lo: e.lo.map((e, t) => i(e, -1, t)),
    hi: e.hi.map((e, t) => i(e, 1, t)),
  };
}
function Bt(e, t) {
  return t === "place" ? [0, e.count, 0, e.instances] : [0, 1, 0, 1];
}
function Vt(e, t) {
  for (let n of e.nodes) {
    t(n);
    n.blocks.forEach((e) => Vt(e, t));
  }
}
function Ht(e) {
  return e.flatMap((e) => [e.place ?? [], e.color ?? []].flat());
}
function Ut(e, t) {
  let [, , , n = 0, r = 0] = t.body.out,
    i = Ct(-0xde0b6b000000000, k),
    a = (t) => zt(e.rangeAt(t), 1e-5, 0, i);
  return e.showing(t) ? [a(n), a(r)] : void 0;
}
function Wt(e) {
  G(gt(e), W);
  let { fps: t, pool: n, values: r, passes: i, ...a } = e,
    o = O,
    s = `its numbers, ints and tables hold more than ${o.bits} bits: a theme's ground stays vector, so draw it with fewer or rounder numbers`;
  G(Object.keys(a).length === 0, W);
  G(t === 30 || t === 60, "fps is 30 or 60");
  G(Array.isArray(n) && Array.isArray(r), W);
  G(n.length <= o.bits, s);
  G(r.length <= o.values, `values holds at most ${o.values}`);
  G(ht(i, o.passes), `a shader has at most ${o.passes} passes, tables included`);
  let c = new Tt(n.length, r.length),
    l = Array.from(n, (e) => c.number(e)),
    u = Array.from(i, (e, t) => {
      G(gt(e), W, { pass: t });
      let n = Object.entries(e).filter((e) => e[1] !== void 0);
      return Object.fromEntries(n);
    }),
    d = Array.from(r, (e) => {
      G(ht(e, 2), W);
      let t = [c.number(e[0]), c.number(e[1])];
      return (G(t[0] <= t[1], "a value's range is [low, high]"), t);
    });
  u.forEach((e, t) => c.pass(e, t));
  G(
    c.passes.reduce((e, { kind: t }) => e + +(t === "picture"), 0) === 1,
    "a shader has exactly one picture",
  );
  let f = 0;
  for (let [e, t] of c.passes.entries()) {
    let n = c.passes[t.into],
      { place: r, color: i } = u[e];
    if (t.kind === "shapes") {
      f += t.count * t.instances;
      G(t.into < 0 || n?.kind === "buffer", W, { pass: e });
      G(n?.float !== 32, "shapes cannot draw into a buffer with float: 32; use float: 16", {
        pass: e,
      });
      G(f <= o.vertices, `the shapes have more than ${o.vertices} vertices`, {
        pass: e,
      });
      t.place = c.program(r, e, "place");
    }
    if (n && t.kind === "shapes") {
      n.isDrawnInto = !0;
    }
    if (i !== void 0 || t.kind === "picture") {
      t.color = c.program(i, e, "color");
    }
  }
  let p = Ht(c.passes);
  for (let e of p) {
    let { kind: t, into: n } = c.passes[e.pass];
    if (t === "shapes" && n >= 0 && !c.passes[n].color) {
      Vt(e.body, ({ op: t, number: r, step: i }) =>
        G(
          r !== n || !/^(at|sample)$/.test(t),
          "shapes cannot read the empty buffer they draw into: it would give zeros, so give that buffer a body or read another",
          { ...kt(e), step: i },
        ),
      );
    }
  }
  let m = [...c.ints].reduce(Et, c.bits),
    h = xt(c.text.join());
  G(m <= o.bits, s);
  G(
    h <= o.packedBytes,
    `it packs to more than ${o.packedBytes} bytes: repeat code with functions and loops, or write less`,
  );
  G(
    bt(e) <= o.jsonChars,
    `it is more than ${o.jsonChars} characters as JSON: call less, or move repeated work into a for loop`,
  );
  G(
    p.reduce((e, t) => e + t.unrolled + t.handed, 0) <= o.unrolledInAll,
    Ot(o.unrolledInAll, "unrolled in all its passes"),
  );
  for (let { inputs: e, textures: t, pass: n } of p) {
    let r =
      [...st, "pointer", "value"].some((t) => e.has(t)) ||
      [...t].some((e) => {
        let t = c.passes[e];
        return t?.isDrawnInto || (t?.color && !t.once);
      });
    G(
      !c.passes[n]?.once || !r,
      "a once buffer may not depend on time, frame, pointers, values or a buffer that moves",
      { pass: n },
    );
  }
  let g = c.types.length * 4,
    _ = {
      fps: t,
      pool: l,
      values: d,
      passes: c.passes,
      types: c.types,
      hull: {
        lo: new Float64Array(g).fill(1 / 0),
        hi: new Float64Array(g).fill(-1 / 0),
      },
      steps: c.steps,
      guards: 0,
      bits: m,
      packedBytes: h,
      reads: {
        pointers: p.some(({ inputs: e }) => e.has("pointer") || e.has("pointerCount")),
        scene: p.some(({ textures: e }) => e.has(-1)),
        values: [...c.valuesRead].sort(),
      },
    };
  return (Gt(_), _);
}
function Gt(e) {
  let t = new Ft(e);
  for (let t of e.passes) t.held = t.color || t.isDrawnInto ? wt(t) : t.held;
  for (let n of [1, 2]) {
    t.round = n;
    for (let r of e.passes) {
      let { place: i, color: a } = r,
        o = { isStart: !0, turn: [0, r.repeat - 1] },
        s = wt(r.kind === "picture" ? void 0 : e.passes[r.into]);
      for (let e of Ht([r]))
        Vt(e.body, (e) => {
          e.guards = e.may = 0;
        });
      if (
        (i &&
          (t.run(i, { ...o, cut: Bt(r, "place") }), (i.bounds = Ut(t, i) ?? [Ct(0, 0), Ct(0, 0)])),
        a)
      ) {
        let [e, n] = i?.bounds ?? [];
        t.run(a, { ...o, cut: Bt(r, "color"), a: e, b: n });
      }
      if (a && n === 1) {
        let e = zt(t.rangeAt(a.body.out[0]), 0, 0, s),
          n = r.float === 32 ? e : zt(e, r.float ? 2 ** -9 : 0, r.float ? 2 ** -14 : 1 / 255, s);
        a.bounds = [r.kind === "buffer" ? e : s];
        r.held = r.isDrawnInto ? s : Rt(n, Ct(0, 0));
      }
    }
  }
  for (let t of Ht(e.passes))
    Vt(t.body, (t) => {
      e.guards += (t.guards & 1) + (t.guards >> 1);
    });
}
function Kt(e) {
  try {
    return Wt(e);
  } catch (e) {
    return e instanceof ft
      ? { refused: e.message, ...e.at }
      : { refused: "this shader could not be read" };
  }
}
function qt({ ops: e, bytes: t }) {
  return e + t * V;
}
function Jt(e) {
  return e ? 8 / B[0] : 8;
}
function Yt({ pass: e, scene: t, spent: n, paint: r }, [i, a, o]) {
  let [s, c, l, u] = t.cut,
    [d, f] = e.place ? [48, Math.ceil(48 / e.count)] : [Jt(o) / i, Jt(o) / a],
    p = Math.ceil((c - s) / d - 1e-6),
    m = Math.ceil((u - l) / f - 1e-6),
    [, h, g] = r?.saving[0] ? r.saving : n.saving,
    _ = s + Math.ceil(p / 2) * d,
    v = l + Math.ceil(m / 2) * f,
    [y, b] = [p > 1 ? h : 0, m > 1 ? g : 0];
  return y + b === 0
    ? void 0
    : (y === b ? p > m : y > b)
      ? [
          [s, _, l, u],
          [_, c, l, u],
        ]
      : [
          [s, c, l, v],
          [s, c, v, u],
        ];
}
function Xt(e, t) {
  let n = e.push(t) - 1;
  for (; n > 0 && e[(n - 1) >> 1].worth < t.worth; n = (n - 1) >> 1) e[n] = e[(n - 1) >> 1];
  e[n] = t;
}
function Zt(e) {
  let [t] = e,
    n = e.pop(),
    r = 0;
  for (
    let t = 1;
    n && t < e.length && ((t += +((e[t + 1]?.worth ?? -1) > e[t].worth)), !(e[t].worth <= n.worth));
    t = r * 2 + 1
  ) {
    e[r] = e[t];
    r = t;
  }
  return (n && e.length > 0 && (e[r] = n), t);
}
function Qt(e, t) {
  let [n, r, i] = [0, 0, 0];
  for (let { spent: a, paint: o } of e) {
    let [e, s] = a.again.get(t) ?? [0, 0];
    n = Math.max(n, e);
    r += s;
    i = Math.max(i, o?.again.get(t)?.[1] ?? 0);
  }
  return Math.min(n, r) + i;
}
function $t(e, t, n) {
  let r = new Ft(e),
    i = [],
    a = [],
    o = (t) => (t.kind === "picture" ? void 0 : e.passes[t.into]),
    s = (e) => {
      let [n, r] = Nt(o(e), t),
        i = (ue[0] * ue[1]) / (t[0] * t[1]);
      return Math.min(O.cover, e.cover * i) * n * r;
    },
    c = (e, n, c, l) => {
      let { place: u, color: d } = e,
        [f, p, m, h] = n.cut,
        [g, _, v] = Nt(o(e), t),
        { work: y } = r,
        b = r.run(u ?? d, n),
        x = u?.body.out.reduce((e, t) => e | It(r.marks[t]), 0),
        [S, C] = (u && Ut(r, u)) ?? [],
        w = S && r.run(d, { ...n, cut: [0, 1, 0, 1], a: S, b: C, placed: x }),
        T = (e, t) => Math.ceil(e / t - 1e-6) * t,
        E = u
          ? p - f < e.count
            ? T(p - f, 48) * (h - m)
            : T(e.count * (h - m), 48)
          : T((p - f) * g, Jt(v)) * T((h - m) * _, Jt(v)) * c,
        ee = [b, w].map((e, t) => {
          let n = t ? l?.paint : l?.spent;
          return e && n ? qt(n) - qt(e) : 1;
        }),
        te = (l?.trust ?? 1) / (ee.some(Boolean) ? 1 : 2),
        ne = v ? B[0] ** 2 : 1,
        re = {
          pass: e,
          scene: n,
          repeats: c,
          runs: E,
          spent: b,
          paint: w,
          trust: te,
          worth:
            ((b.saving[0] * E * (u ? 1 : ne) + (w?.saving[0] ? qt(w) * s(e) * ne : 0)) * te) /
            (r.work - y),
        };
      if ([b, w].some((e) => e && e.saving[0] > qt(e) / 20)) {
        Xt(i, re);
      } else {
        a.push(re);
      }
    };
  for (let r of e.passes) {
    let e = Bt(r, r.place ? "place" : "color"),
      i = r.repeat > 1 && r.color?.inputs.has("turn");
    if (r.color && (n || !r.once)) {
      let a = r.repeat - 1;
      c(r, { window: t, isStart: n, cut: e, turn: [0, i ? 0 : a] }, i ? 1 : r.repeat);
      if (i) {
        c(r, { window: t, isStart: n, cut: e, turn: [1, a] }, a);
      }
    }
  }
  let l = r.work + 15e5 * (n ? 0.25 : 0.75);
  for (let e = Zt(i); e; e = Zt(i)) {
    let { pass: n, scene: i, repeats: s } = e,
      u = Nt(o(n), t),
      d = r.work < l ? Yt(e, u) : void 0;
    d?.forEach((t) => c(n, { ...i, cut: t }, s, e));
    if (!d) {
      a.push(e);
    }
  }
  let u = [];
  return {
    bills: e.passes.map((n, r) => {
      let i = a.filter((e) => e.pass === n),
        c = o(n),
        [l, d, f] = Nt(c, t),
        p = Pt(c),
        m = [0, 0];
      for (let { scene: e, repeats: t, spent: n, paint: r } of i) {
        let i = (n.serial + (r?.serial ?? 0)) * t;
        m[e.turn[0]] = Math.max(m[e.turn[0]], i);
      }
      let h = [0, 0, 0, 0, (m[0] + m[1]) / pe],
        g = (e, t, n, r) => {
          h[n ? 2 : 0] += e.ops * t;
          h[n ? 3 : 1] += e.bytes * t;
          e.byStep.forEach((e, n) => (r[n] += e * t));
        },
        _ = new Float64Array(n.place?.steps ?? 0),
        v = new Float64Array(n.color?.steps ?? 0),
        y = i.flatMap((e) => e.paint ?? []),
        b = y.reduce((e, t) => (e && qt(e) >= qt(t) ? e : t), void 0),
        x = 0;
      for (let e of i) {
        g(e.spent, e.runs, f && !n.place, n.place ? _ : v);
        x |= e.spent.textures | (e.paint?.textures ?? 0);
      }
      if (b) {
        let e = Math.max(...y.map((e) => e.ops));
        g({ ...b, ops: e, bytes: Math.max(...y.map((e) => e.bytes)) }, s(n), f, v);
      }
      let [, S, , C] = h;
      if (i.length > 0) {
        let e = c?.filter === "mipmap" ? (l * d * 5) / 3 : 0,
          t = n.place ? (b ? s(n) * 2 : 0) + (n.clear ? l * d : 0) : l * d * n.repeat;
        h[f ? 3 : 1] += (t + e) * p;
        let r = n.draw === "strip" ? 480 : 156;
        h[1] += n.place ? n.count * n.instances * r : 0;
      }
      for (let r = -1; r < e.passes.length; r++) {
        let a = e.passes[r],
          [o, s, c] = Nt(a, t),
          l = ((x >>> (r + 1)) & 1) + Qt(i, r);
        h[c ? 3 : 1] += l * o * s * Pt(a) * n.repeat;
      }
      return (
        u.push({ at: { pass: r }, ops: (h[1] + h[3] - S - C) * V }),
        _.forEach((e, t) => u.push({ at: { pass: r, stage: "place", step: t }, ops: e })),
        v.forEach((e, t) => u.push({ at: { pass: r, stage: "color", step: t }, ops: e })),
        h
      );
    }),
    places: u,
  };
}
function en(e, t, n) {
  return t > e ? 0 : Math.min(B[1], Math.sqrt((e - t) / (n || A)));
}
function tn(e, t = ue, n = t[0] * t[1]) {
  let r = $t(e, t, !1),
    i = Ht(e.passes).some(
      ({ inputs: t, pass: n }) => t.has("frame") || t.has("fresh") || e.passes[n]?.once,
    )
      ? $t(e, t, !0)
      : r,
    a = t[0] * t[1],
    o = Math.min(me, n / 144),
    s = [o * 40, o * 72, 0, 0, 300 / pe],
    { scene: c } = e.reads,
    l = [me * 436, a * (c ? 12 : 4)];
  for (let n of e.passes) {
    let [e, r, i] = Nt(n, t),
      a = n.kind === "buffer" ? 2 : +(n.kind === "table"),
      o = n.filter === "mipmap" && n.float !== 32 ? 4 / 3 : 1;
    l[+!!i] += e * r * Pt(n) * a * o;
    let s = n.draw === "strip" ? 168 : 52;
    l[0] += n.place ? n.count * n.instances * s : 0;
  }
  let u = (e, t, n) => e[n] / fe[t].ops + e[n + 1] / fe[t].bytes,
    d = (e, t, n) => Math.max(e[4], u(e, t, 0) + u(e, t, 2) * n ** 2),
    f = (e, t, n) => {
      let r = B[1];
      for (let i = 0; i <= e.length; i++) {
        let [i, a] = [0, 0];
        for (let n of e) {
          let e = d(n, t, r) === n[4];
          i += e ? n[4] : u(n, t, 0);
          a += e ? 0 : u(n, t, 2);
        }
        r = Math.min(r, en(n, i, a));
      }
      return r;
    },
    p = 300 / e.fps,
    m = en(O.bytes, l[0], l[1]),
    [h, g] = [0, 1].map((e) => ({
      frame: f([...r.bills, s], e, p),
      start: f([...i.bills, s], e, 150),
    })),
    _ = [Math.min(h.frame, h.start, m), Math.min(g.frame, g.start, m)],
    v = _[1] < B[0],
    y = v ? g : h,
    b = y.start < y.frame,
    { places: x } = b ? i : r,
    S = x.reduce((e, t) => e + t.ops, 0),
    C = (e) => {
      let [t = 0, n = 0] = [0, 1].map((t) => d(e, t, Math.max(B[0], _[t])));
      return [t, n];
    };
  return {
    verdict: v ? "refused" : _[0] < B[0] ? "fast" : "any",
    ...(v && {
      reason:
        m < B[0]
          ? "its buffers take more than 160 MB: use a smaller scale, size or float"
          : b
            ? "its first frame could take over 150 ms even on a fast GPU"
            : `a frame could take over ${p} ms even on a fast GPU at half sharpness`,
    }),
    sharpness: _,
    sharpestInMemory: m,
    passes: e.passes.map((e, t) => ({
      frameMs: C(r.bills[t]),
      startMs: C(i.bills[t]),
    })),
    bytes: l[0] + l[1] * Math.max(B[0], _[1]) ** 2,
    dearest: x
      .filter((e) => e.ops > 0)
      .map(({ at: e, ops: t }) => ({ at: e, share: t / S }))
      .sort((e, t) => t.share - e.share),
  };
}
function J(e) {
  let t = String(vt(e)),
    n = /[.e]/.test(t) ? t : `${t}.`;
  return e < 0 ? `(${n})` : n;
}
function nn(e) {
  return `vec4(${e.map(J).join(", ")})`;
}
const rn = [
    "#version 300 es",
    "precision highp float; precision highp int; precision highp sampler2D;",
    "uniform vec3 iResolution; uniform vec2 iScreen; uniform vec4 iMouse; uniform vec4 iComposer;",
    "uniform float iTime; uniform float iTimeDelta; uniform float iStill; uniform bool iFresh;",
    "uniform int iFrame; uniform int iRepeat; uniform int iPointerCount;",
    "uniform vec4 iPointer[4]; uniform vec4 iPointerInfo[4]; uniform sampler2D iScene;",
    ...`nz(d): return d < 0. ? min(d, -1e-18) : max(d, 1e-18);
fin(x): return (floatBitsToUint(x) & 2139095040u) == 2139095040u ? 0. : x;
fmod(x, y, d, n): return clamp(x - y * floor((x + n * sign(y)) / d), min(y, 0.), max(y, 0.));
frem(x, y, d, n): return clamp(x - y * trunc((x + n * sign(x)) / d), max(min(x, 0.), -abs(y)), min(max(x, 0.), abs(y)));
turn(x): return abs(x) > ${J(L)} ? fmod(x, ${J(I)}, ${J(I)}, 0.) : x;
quot(x, y, d, n): return trunc((x + n * sign(x)) / d);
ease(x, from, d): float t = clamp((x - from) / d, 0., 1.); return min(t * t * (3. - 2. * t), 1.);`
      .split(
        `
`,
      )
      .flatMap((e) => {
        let [, t, n = "", r] = /^(\w+)\((.*?)\): (.*)/.exec(e) ?? [],
          i = n.split(", ");
        return [1, 2, 3, 4].map((e) => {
          let n = ut[e],
            a = Array.from(
              "xyzw".slice(0, e),
              (e) => `${t}(${i.map((t) => `${t}.${e}`).join(", ")})`,
            );
          return `${n} ${t}(${i.map((e) => `${n} ${e}`).join(", ")}) { ${e === 1 ? r : `return ${n}(${a.join(", ")});`} }`;
        });
      }),
    `int wrap(float x) { float m = abs(trunc(x)); m = m - floor(m * ${J(2 ** -32)}) * 4294967296.; return x < 0. ? 0 - int(uint(m)) : int(uint(m)); }`,
    "vec4 texel(sampler2D s, vec2 c) { ivec2 last = textureSize(s, 0) - 1; return texelFetch(s, clamp(ivec2(clamp(c, vec2(0), vec2(last))), ivec2(0), last), 0); }",
  ],
  an = new Map([
    ["add", "+"],
    ["sub", "-"],
    ["mul", "*"],
    ["lt", "<"],
    ["le", "<="],
    ["eq", "=="],
  ]),
  on = new Map([
    ["dx", "dFdx"],
    ["dy", "dFdy"],
    ["fwidth", "fwidth"],
  ]);
var sn = class {
  constructor(e) {
    this.shader = e;
    this.lines = [];
    this.samplers = new Map([[-1, "iScene"]]);
    e.passes.forEach((e, t) => {
      if (e.kind === "buffer" || e.kind === "table") {
        this.samplers.set(t, `b${this.samplers.size - 1}`);
      }
    });
    this.head = [
      ...rn,
      ...[...this.samplers.values()].slice(1).map((e) => `uniform sampler2D ${e};`),
      ...e.values.map((e, t) => `uniform float v${t};`),
    ].join(`
`);
  }
  name(e) {
    return e <= this.shader.pool.length ? J(this.shader.pool[e - 1]) : `t${e}`;
  }
  program(e, { stage: t, body: n, bounds: r }) {
    let [i = "", a, o, s, c] = n.out.map((e) => this.name(e)),
      l = (e, t) => `clamp(${e}, ${nn(t?.lo ?? [])}, ${nn(t?.hi ?? [])})`;
    return (
      (this.lines = [
        this.head,
        t === "place"
          ? "void mainVertex(out vec4 position, out vec4 a, out vec4 b) {"
          : e.place
            ? `void mainImage(out vec4 color, vec4 a, vec4 b) {\na = ${l("fin(a)", e.place.bounds[0])}; b = ${l("fin(b)", e.place.bounds[1])};`
            : "void mainImage(out vec4 color, in vec2 pixel) {",
        `vec2 S = clamp(iScreen, 1., ${de}.), R = clamp(iResolution.xy, 1., ${z}.);`,
        t === "place" ? "" : "vec2 P = clamp(gl_FragCoord.xy, vec2(.5), R - .5);",
      ]),
      this.body(e, n),
      this.lines.push(
        t === "place"
          ? `position = ${i} ? vec4(clamp(${a}, -1e6, 1e6), 0, 1) : vec4(0, 0, 1e6, 1); gl_PointSize = clamp(${o}, 1., 64.); a = ${i} ? ${s} : vec4(0); b = ${i} ? ${c} : vec4(0);`
          : `color = ${l(i, r[0])};`,
        "}",
      ),
      this.lines.join(`
`)
    );
  }
  body(e, t) {
    for (let n of t.nodes) {
      let [t, r] = n.blocks,
        i = (e) => ut[this.shader.types[n.slot + e]],
        a = (t, r) => {
          this.lines.push(r);
          this.body(e, t);
          t.out.forEach((e, t) => this.lines.push(`t${n.slot + t} = ${this.name(e)};`));
          this.lines.push("}");
        };
      if (!t) {
        let t = this.expression(e, n),
          r = n.code > at,
          a =
            n.guards & 2 ? (r ? `clamp(fin(${t}), -${N}., ${N}.)` : `clamp(${t}, -1e18, 1e18)`) : t;
        this.lines.push(`${i(0)} t${n.slot} = ${a};`);
      } else if (r) {
        t.out.forEach((e, t) => this.lines.push(`${i(t)} t${n.slot + t};`));
        if (n.may & 1) {
          a(t, n.may & 2 ? `if (${this.name(n.args[0])}) {` : "{");
        }
        if (n.may & 2) {
          a(r, n.may & 1 ? "else {" : "{");
        }
      } else {
        let e = `n${n.inner}`;
        n.args.forEach((e, t) => this.lines.push(`${i(t)} t${n.slot + t} = ${this.name(e)};`));
        a(
          t,
          [
            `for (int ${e} = 0; ${e} < ${n.number}; ${e}++) {`,
            `float t${n.inner} = float(${e});`,
            ...n.args.map((e, t) => `${i(t)} t${n.inner + 1 + t} = t${n.slot + t};`),
          ].join(`
`),
        );
      }
    }
  }
  expression(e, t) {
    let { op: n, type: r } = t,
      i = ut[r],
      a = t.args.map((e) => this.name(e)),
      [o, s, c] = a.map((e, n) =>
        this.shader.types[t.args[n]] === 1 && r > 1 && r <= 4 && t.code < nt ? `${i}(${e})` : e,
      ),
      l = (t.guards & 1) > 0,
      u = (e, t) => (l ? t : e),
      d = this.samplers.get(t.number),
      f = r === 5;
    switch (n) {
      case "input":
        return ot.get(t.input).glsl.replace("TURNS", String(e.repeat - 1));
      case "value": {
        let [e, n] = this.shader.values[t.number];
        return `clamp(v${t.number}, ${J(e)}, ${J(n)})`;
      }
      case "int":
        return `int(${t.number >>> 0}u)`;
      case "pointer": {
        let e = `clamp(int(clamp(${o}, 0., 3.)), 0, 3)`;
        return t.number
          ? `clamp(iPointerInfo[${e}], vec4(0), vec4(1e6, 1, 1, 1e6))`
          : `clamp(iPointer[${e}], -4., 5.)`;
      }
      case "swizzle":
        return this.shader.types[t.args[0]] === 1
          ? `${i}(${o})`
          : `${o}.${t.lanes.map((e) => "xyzw"[e]).join("")}`;
      case "vector":
        return `${i}(${a.join(", ")})`;
      case "at":
        return `texel(${d}, ${o})`;
      case "size":
        return `vec2(textureSize(${d}, 0))`;
      case "sample":
        return `textureLod(${d}, ${u(o, `clamp(${o}, -${ce}., ${ce}.)`)}, clamp(${s}, 0., 12.))`;
      case "row": {
        let e = "xyzw"[t.lanes[0] ?? 0];
        return r === 6
          ? `(int(texel(${d}, vec2(${o}, 0)).${e}) | int(texel(${d}, vec2(${o}, 1)).${e}) << 16)`
          : `texel(${d}, vec2(${o}, 0)).${"xyzw".slice(0, r)}`;
      }
      case "div":
        return `(${o} / ${u(s, `nz(${s})`)})`;
      case "neg":
        return `(-${o})`;
      case "sqrt":
        return `sqrt(${u(o, `max(${o}, 0.)`)})`;
      case "sin":
      case "cos":
        return `${n}(${u(o, `turn(${o})`)})`;
      case "exp":
        return `exp(${u(o, `min(${o}, 41.)`)})`;
      case "log":
        return `log(${u(o, `max(${o}, 1e-30)`)})`;
      case "tanh":
        return `tanh(${u(o, `clamp(${o}, -15., 15.)`)})`;
      case "mod":
      case "rem":
      case "quot":
        return `${n === "quot" ? n : `f${n}`}(${o}, ${s}, ${u(s, `nz(${s})`)}, ${i}(${t.isExact ? ".5" : "0"}))`;
      case "pow":
        return u(`pow(${o}, ${s})`, `exp2(min(${s} * log2(max(${o}, 1e-30)), 59.))`);
      case "atan":
        return `atan(${o}, ${u(s, `nz(${s})`)})`;
      case "clamp":
        return `min(max(${o}, ${s}), ${c})`;
      case "smoothstep":
        return `ease(${c}, ${o}, ${u(`${s} - ${o}`, `nz(${s} - ${o})`)})`;
      case "dx":
      case "dy":
      case "fwidth": {
        let e = `${on.get(n)}(${o})`,
          r = J(t.bound);
        return u(e, `clamp(fin(${e}), ${n === "fwidth" ? "0." : `-${r}`}, ${r})`);
      }
      case "normalize":
        return u(`normalize(${o})`, `(${o} * inversesqrt(max(dot(${o}, ${o}), 1e-36)))`);
      case "and":
        return `(${o} ${f ? "&&" : "&"} ${s})`;
      case "or":
        return `(${o} ${f ? "||" : "|"} ${s})`;
      case "xor":
        return `(${o} ${f ? "!=" : "^"} ${s})`;
      case "not":
        return `(${f ? "!" : "~"}${o})`;
      case "shl":
        return `(${o} << (${s} & 31))`;
      case "shr":
        return `(${o} >> (${s} & 31))`;
      case "ushr":
        return `int(uint(${o}) >> uint(${s} & 31))`;
      case "toInt":
        return `${u("int", "wrap")}(${o})`;
      case "signed":
        return `float(${o})`;
      case "unsigned":
        return `float(uint(${o}))`;
      case "select":
        return `(${o} ? ${s} : ${c})`;
      default:
        return an.has(n)
          ? `(${o} ${an.get(n)} ${s})`
          : `${n}(${[o, s, c].slice(0, a.length).join(", ")})`;
    }
  }
};
function cn(e) {
  let t = new sn(e),
    n = e.passes.map((e, n) => {
      let { kind: r, size: i, scale: a, float: o, filter: s, wrap: c, place: l, color: u } = e,
        d = t.samplers.get(n),
        f = u && t.program(e, u),
        p = new Set(Ht([e]).flatMap((e) => [...e.textures])),
        m = Array.from(p, (e) => t.samplers.get(e));
      if (l) {
        let { draw: n, count: r, instances: i, cover: a, blend: o, clear: s } = e,
          c = t.program(e, l);
        return {
          into: e.into < 0 ? "scene" : t.samplers.get(e.into),
          draw: n,
          count: r,
          instances: i,
          cover: a,
          blend: o,
          clear: s,
          vertex: c,
          glsl: f,
          samples: m,
        };
      }
      if (r === "table") {
        let t = Array.from({ length: (e.data.length / e.lanes) * 4 }, (t, n) =>
            n % 4 < e.lanes ? e.data[(n >> 2) * e.lanes + (n % 4)] : 0,
          ),
          n = e.isInt ? [...t.map((e) => e & 65535), ...t.map((e) => e >>> 16)] : t,
          { lanes: r, isInt: a } = e;
        return {
          id: d,
          size: i,
          float: o,
          filter: "nearest",
          data: n,
          lanes: r,
          isInt: a,
        };
      }
      return r === "picture"
        ? { glsl: f, samples: m }
        : {
            id: d,
            ...(i && { size: i }),
            ...(a && { scale: a }),
            ...(o && { float: o }),
            ...(s && { filter: s }),
            ...(c && { wrap: c }),
            ...(f && { glsl: f, samples: m, repeat: e.repeat, once: e.once }),
          };
    });
  return {
    fps: e.fps,
    passes: n,
    values: Object.fromEntries(e.values.map(([e, t], n) => [`v${n}`, Math.min(Math.max(0, e), t)])),
  };
}
const ln = 1428840;
function un(e, t) {
  return Math.min(1, Math.sqrt(ln / (e * t)));
}
const dn = 1 / 60,
  [Y, X] = [64, 40],
  fn = [0, 4],
  pn = Y * X * 4,
  mn = pn * 6,
  hn = X * 4 * 2,
  gn = 1 / 20,
  _n = 3e3,
  vn = 341 / 270,
  yn = 0.25,
  bn = 2 ** 32,
  xn = [0, 1, 2, 1, 0, 2],
  Sn = { triangles: 3, strip: 3, lines: 2, points: 1 },
  Cn = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`,
  wn = ["KeptAt", "vA", "vB", "KeptSize"],
  Tn = [0, 4, 52, 4, 104, 4, 48, 1],
  En = [0, 4, 16, 4, 32, 4, 48, 1, -96, 2, -44, 2, 60, 2, 112, 2],
  Dn = `#version 300 es
precision highp float; uniform highp sampler2D a, b, dice; uniform vec3 ground; uniform vec2 span; out vec4 color;
void main(){
vec2 size = vec2(textureSize(a, 0)), cell = size / (span * vec2(${Y * 4}, ${X * 4}));
vec2 at = floor(mod(gl_FragCoord.xy, vec2(${Y * 4}, ${X * 4}))), middle = min(cell, 1.) * .5;
vec2 from=floor(at * cell + middle),to=max(floor((at + 1.)* cell + middle),from + 1.),last=min(to,size);ivec2 roll=ivec2(texelFetch(dice,ivec2(at)/ 4,0).xy * 255. + .5)>> int(at.y)% 4 * 2;int way=int(at.x)+ roll.x & 3;
vec2 mixes = gl_FragCoord.y > ${X * 4}. ? vec2(0) : vec2(way != 1, way != 0), stride = 1. + mixes;
vec2 first=from - mixes * vec2(roll.y & 1,roll.y >> 1 & 1),taps=ceil((to - first)/ stride);vec3 sum=vec3(0);for(float y=first.y;y < last.y;y +=stride.y)for(float x=first.x;x < last.x;x +=stride.x){vec3 shown=textureLod(a,(vec2(x,y)+ stride * .5)/ size,0.).rgb;sum +=mix(shown / 12.92,pow((shown + .055)/ 1.055,vec3(2.4)),step(.04045,shown));}color=vec4(sum /(taps.x * taps.y),(to.x - from.x)*(to.y - from.y));}`,
  On = `#version 300 es
precision highp float; uniform highp sampler2D a, b, dice; uniform vec3 ground; uniform vec2 span; out vec4 color;
void main(){
int lane = int(gl_FragCoord.y) / ${X};
ivec2 cell = ivec2(gl_FragCoord.x, ${X}. - mod(gl_FragCoord.y, ${X}.)), at = (cell + ivec2(0, lane / 4 * ${X})) * 4;
ivec4 roll=ivec4(texelFetch(dice,cell,0)* 255. + .5);vec4 total=vec4(0);float moved=0.;for(int y=0;y < 4;y++)for(int x=0;x < 4;x++){vec4 now=texelFetch(a,at + ivec2(x,y),0);moved=max(moved,distance(sqrt(now.rgb),sqrt(texelFetch(b,at + ivec2(x,y),0).rgb)));int way=x +(roll.x >> y * 2)& 3;if(lane < 1 || lane > 3 || min(way,2)==(lane + 1)% 3)total +=vec4(now.rgb,1)* now.a;}vec3 sum=total.rgb / total.a;if(lane % 4==1)sum=mix(sum,texelFetch(a,at + roll.zw % 4,0).rgb,.5);color=vec4(mix(sum * 12.92,1.055 * pow(sum,vec3(1. / 2.4))- .055,step(.0031308,sum)),step(.001,moved));}`;
function kn(e) {
  return e > 400 ? e * 2 : e;
}
var An = class {
  constructor(e, t, n = {}) {
    this.canvas = e;
    this.options = n;
    this.quality = 1;
    this.gpuMs = 0;
    this.time = 0;
    this.frame = 0;
    this.width = 1;
    this.height = 1;
    this.gridWidth = 1;
    this.gridHeight = 1;
    this.ratio = 1;
    this.screen = [1, 1];
    this.floor = 1;
    this.most = 1;
    this.clearedAt = 0;
    this.isNewScreen = !0;
    this.solved = 1;
    this.drawnQuality = 1;
    this.isResizing = !1;
    this.isComposerNew = !1;
    this.isSceneNew = !1;
    this.isClearDue = !1;
    this.dueValues = {};
    this.startedAt = -1 / 0;
    this.startable = 1 / 0;
    this.programs = [];
    this.buffers = new Map();
    this.coverKept = 0;
    this.pointFit = [1, 1, 1];
    this.read = new Uint8ClampedArray(mn + 144e3);
    this.isBuilt = !1;
    this.isPaused = !1;
    this.hasDrawn = !1;
    this.calm = 0;
    this.held = 0;
    this.countMs = 0;
    this.isTiming = !1;
    this.late = 0;
    this.pace = dn * 2;
    this.idle = 0;
    this.ceiling = 1;
    this.slowMs = 0;
    this.startMs = 0;
    this.pointers = new Map();
    this.serial = 0;
    this.mouse = [0, 0, 0, 0];
    this.composer = [0, 0, 0, 0];
    this.request = 0;
    this.last = 0;
    this.onLost = () => this.stop("lost");
    this.peek = () => {
      this.time += yn;
      this.resume();
    };
    this.tick = (e) => {
      if (((this.request = 0), this.stopped || this.isPaused || !this.isBuilt)) return;
      if (this.options.still) return this.step(this.beat, e);
      let t = this.last ? (e - this.last) / 1e3 : this.beat;
      if (this.idle < 4) {
        if (this.last) {
          this.pace = Math.max(this.beat, Math.min(this.pace, t));
        }
        this.last = ++this.idle < 4 ? e : 0;
        this.request = requestAnimationFrame(this.tick);
        return;
      }
      if (t > this.beat - dn / 4) {
        let n = this.options.isHandheld;
        if (
          ((this.stride += (Math.min(t, gn) - this.stride) * 0.03),
          n && this.submit(this.stride),
          n || this.last)
        ) {
          let n = performance.now();
          if (
            (this.present(Math.min(t, gn), e),
            this.adapt(t, performance.now() - n - this.countMs),
            this.stopped)
          )
            return;
          if (this.calm > 90) {
            this.nap = setTimeout(this.peek, yn * 1e3);
            return;
          }
        }
        this.last = e;
        if (!n) {
          this.submit(this.stride);
        }
      }
      this.request = requestAnimationFrame(this.tick);
    };
    this.passes = t.passes;
    this.beat = this.stride = 1 / t.fps;
    let r = e.getContext("webgl2", {
      alpha: !1,
      antialias: !1,
      depth: !1,
      stencil: !1,
      preserveDrawingBuffer: n.manual,
      powerPreference: "low-power",
    });
    if (!r) throw Error("WebGL2 is not available");
    this.gl = r;
    this.points = D(n.fadeMs);
    this.held = n.carried?.held ?? 0;
    this.slowMs = n.carried?.slowMs ?? 0;
    this.values = { ...t.values };
    this.goals = { ...t.values };
    e.addEventListener("webglcontextlost", this.onLost);
    this.ready = this.build();
  }
  async build() {
    let { gl: e } = this;
    e.getExtension("EXT_color_buffer_float");
    e.getExtension("EXT_color_buffer_half_float");
    let t = e.getExtension("EXT_disjoint_timer_query_webgl2");
    if (t) {
      this.timer = {
        target: t.TIME_ELAPSED_EXT,
        query: e.createQuery(),
        start: e.createQuery(),
      };
    }
    let n = e.getExtension("KHR_parallel_shader_compile");
    this.under = { ...this.target({}, 1, 1), w: 1, h: 1 };
    this.shrunk = [this.target({ float: 16 }, Y * 4, hn), this.target({ float: 16 }, Y * 4, hn)];
    this.gridTarget = this.target({}, Y, X * 6);
    this.pointTarget = this.target({}, 240, 150);
    this.dice = this.texture({}, 240, 150);
    for (let t = 0; t < 150; t++) {
      let n = crypto.getRandomValues(new Uint8Array(960));
      e.texSubImage2D(e.TEXTURE_2D, 0, 0, t, 240, 1, e.RGBA, e.UNSIGNED_BYTE, n);
    }
    this.gridBuffer = e.createBuffer();
    e.bindBuffer(e.PIXEL_PACK_BUFFER, this.gridBuffer);
    e.bufferData(e.PIXEL_PACK_BUFFER, this.read.length, e.DYNAMIC_COPY);
    e.bindBuffer(e.PIXEL_PACK_BUFFER, null);
    let r = [
        this.link(
          {},
          Cn,
          `#version 300 es
precision highp float; uniform highp sampler2D a, b, dice; uniform vec3 ground; uniform vec2 span; out vec4 color;
void main() { vec4 under = texture(b, gl_FragCoord.xy / span); color = vec4(under.rgb + ground * (1. - under.a), 1); }`,
        ),
        this.link({}, Cn, Dn),
        this.link({}, Cn, On),
        this.link(
          {},
          Cn,
          `#version 300 es
precision highp float; uniform highp sampler2D a, b, dice; uniform vec3 ground; uniform vec2 span; out vec4 color;
void main(){vec2 spot=(texelFetch(dice,ivec2(gl_FragCoord.xy),0).xy * 255. + .5)/ 256.;vec2 size=vec2(textureSize(a,0)),at=min(floor((floor(gl_FragCoord.xy)+ spot)* span),size - 1.);color=vec4(texelFetch(a,ivec2(at.x,size.y - 1. - at.y),0).rgb,1);}`,
        ),
        this.link(
          {},
          `#version 300 es
layout(location=0)in vec4 p;layout(location=1)in vec4 q;layout(location=2)in vec4 r;layout(location=3)in float size;uniform int count,corners,stride;uniform vec2 pixel;flat out float share;void main(){vec2 a=p.xy / p.w * .5,b=corners > 1 ? q.xy / q.w * .5 : a,c=corners > 2 ? r.xy / r.w * .5 : b;vec2 pad=pixel *(corners > 1 ? 1.5 : size * .5 + 1.),far=max(abs(a),max(abs(b),abs(c)));vec2 box=max(min(max(a,max(b,c))+ pad,.5)- max(min(a,min(b,c))- pad,-.5),0.);float inside=abs(determinant(mat2(b - a,c - a)))* .5 + 4. * dot(box,pixel.yx);share=corners > 1 && max(far.x,far.y)< 64. ? min(box.x * box.y,inside): box.x * box.y;uvec2 bits=max(floatBitsToUint(abs(a)),max(floatBitsToUint(abs(b)),floatBitsToUint(abs(c))));if(max(bits.x,bits.y)>=0x7f800000u || !(p.w > 0. &&(corners < 2 || q.w > 0.)&&(corners < 3 || r.w > 0.)))share=corners > 1 ? 1. : 4. * pad.x * pad.y;if(gl_VertexID * stride % count + corners > count || p.z > p.w || corners > 1 && q.z > q.w || corners > 2 && r.z > r.w)share=0.;gl_PointSize=1.;
gl_Position = vec4((vec2(gl_VertexID % 16, gl_VertexID / 16 % 16) + .5) / 8. - 1., 0, 1);
}`,
          `#version 300 es
precision highp float; flat in float share; out vec4 color; void main() { color = vec4(share * 128.); }`,
        ),
        this.link(
          {},
          Cn,
          `#version 300 es
precision highp float; uniform highp sampler2D a, b, dice; uniform vec3 ground; uniform vec2 span; out vec4 color;
void main(){float sum=0.;
for (int y = 0; y < 16; y++) for (int x = 0; x < 16; x++) sum += texelFetch(a, ivec2(x, y), 0).r;
color=vec4(sum / 128.,0,0,1);}`,
        ),
        ...this.passes
          .filter((e) => e.glsl)
          .map((e) =>
            e.into
              ? this.link(
                  e,
                  `#version 300 es
layout(location=0)in vec4 KeptAt;layout(location=1)in vec4 KeptA;layout(location=2)in vec4 KeptB;layout(location=3)in float KeptSize;layout(location=4)in mat4x2 near;uniform highp sampler2D Covered;uniform float most;uniform int corners,span;out vec4 vA,vB;void main(){vec4 sum=texelFetch(Covered,ivec2(0),0);int corner=span > 0 ? gl_VertexID / span : gl_VertexID % corners;int hidden=int(near[0].x > near[0].y)| int(near[1].x > near[1].y)<< 1 | int(KeptAt.z > KeptAt.w)<< 2 | int(near[2].x > near[2].y)<< 3 | int(near[3].x > near[3].y)<< 4;vA=KeptA;vB=KeptB;gl_PointSize=KeptSize;gl_Position=sum.a > .5 && sum.r <=most &&(hidden >> 2 - corner &(1 << corners)- 1)==0 ? KeptAt : vec4(0,0,2,1);}`,
                  e.glsl +
                    `
in vec4 vA, vB; out vec4 outColor; void main() { mainImage(outColor, vA, vB); }`,
                )
              : this.link(
                  e,
                  Cn,
                  e.glsl +
                    `
out vec4 outColor; void main() { mainImage(outColor, gl_FragCoord.xy); }`,
                ),
          ),
      ],
      i = r.filter(({ pass: e }) => e.into);
    for (let e of i)
      e.keeps = this.link(
        e.pass,
        e.pass.vertex +
          `
out vec4 KeptAt, vA, vB; out float KeptSize; void main() { gl_PointSize = 1.; vA = vB = vec4(0); mainVertex(KeptAt, vA, vB); KeptSize = gl_PointSize >= 1. ? min(gl_PointSize, 64.) : 1.; }`,
        `#version 300 es
void main() {}`,
        wn,
      );
    if (i.length > 0) {
      this.holdShapes(i);
    }
    let a = r.length;
    for (
      r.push(...i.map((e) => e.keeps));
      n &&
      !e.isContextLost() &&
      !r.every(({ program: t }) => e.getProgramParameter(t, n.COMPLETION_STATUS_KHR));
    )
      await g(16);
    if (e.isContextLost()) return;
    r.forEach((e) => this.check(e));
    let o = e.getParameter(e.MAX_COMBINED_TEXTURE_IMAGE_UNITS);
    if (this.passes.some(({ samples: e = [] }) => e.length >= o))
      throw Error("this device has too few texture units for the shader");
    [this.behind, this.shrink, this.toGrid, this.toPoints, this.cover, this.sum, ...this.programs] =
      r.slice(0, a);
    this.isBuilt = !0;
    this.wake();
  }
  holdShapes(e) {
    let { gl: t } = this,
      n = (e, n) => {
        let r = t.createVertexArray();
        t.bindVertexArray(r);
        for (let r = 0; r < e.length / 2; r++) {
          t.enableVertexAttribArray(r);
          t.vertexAttribPointer(r, e[r * 2 + 1], t.FLOAT, !1, 52 * n, 104 + e[r * 2]);
        }
        return r;
      },
      r = t.getExtension("EXT_float_blend") ? 32 : 16;
    this.coverKept = r === 32 ? 1 : 1 / 1.34;
    this.covers = [16, 1].map((e) => this.target({ float: r, filter: "nearest" }, e, e));
    this.kept = t.createBuffer();
    t.bindBuffer(t.ARRAY_BUFFER, this.kept);
    let i = 0;
    for (let r of e) {
      let { count: e = 0, instances: a = 1, draw: o = "triangles" } = r.pass,
        s = Sn[o],
        c = o === "strip" ? 1 : s,
        l = e - (e % c),
        u = o === "strip" ? e * a : 0,
        d = u ? Math.max(0, e - 2) * 3 : 0,
        f = Uint32Array.from(
          { length: d * a },
          (t, n) => Math.floor(n / d) * e + Math.floor((n % d) / 3) + xn[(n % d) % 6] * (u + 1),
        );
      r.shapes = {
        count: l,
        corners: s,
        stride: c,
        length: (l / c) * a,
        span: u,
        order: f.length,
        toCover: n(Tn, c),
        toDraw: n(En, 1),
      };
      t.bindBuffer(t.ELEMENT_ARRAY_BUFFER, t.createBuffer());
      t.bufferData(t.ELEMENT_ARRAY_BUFFER, f, t.STATIC_DRAW);
      i = Math.max(i, u * 3, l * a);
    }
    t.bufferData(t.ARRAY_BUFFER, i * 52 + 208, t.DYNAMIC_COPY);
    t.bindVertexArray(null);
    t.bindBuffer(t.ARRAY_BUFFER, null);
  }
  keep(e, t, n, r) {
    let { gl: i, cover: a, sum: o, covers: s } = this;
    i.enable(i.RASTERIZER_DISCARD);
    let c = t.length * t.stride * 52;
    i.bindBufferRange(i.TRANSFORM_FEEDBACK_BUFFER, 0, this.kept, 104, c + 104);
    i.beginTransformFeedback(i.POINTS);
    i.drawArraysInstanced(i.POINTS, 0, t.count, e.instances ?? 1);
    i.endTransformFeedback();
    i.bindBufferBase(i.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    i.disable(i.RASTERIZER_DISCARD);
    i.bindBuffer(i.COPY_READ_BUFFER, this.kept);
    for (let e of t.span ? [1, 2] : [])
      i.copyBufferSubData(i.COPY_READ_BUFFER, i.COPY_READ_BUFFER, 104, 104 + c * e, c);
    i.bindBuffer(i.COPY_READ_BUFFER, null);
    i.blendFunc(i.ONE, i.ONE);
    i.activeTexture(i.TEXTURE0 + 0);
    i.bindTexture(i.TEXTURE_2D, null);
    this.useShapes(a, t);
    i.uniform2f(a.at.pixel, 1 / n, 1 / r);
    i.bindFramebuffer(i.FRAMEBUFFER, s[0].fbo);
    i.viewport(0, 0, 16, 16);
    i.clear(i.COLOR_BUFFER_BIT);
    i.bindVertexArray(t.toCover);
    i.drawArrays(i.POINTS, 0, t.length);
    i.bindVertexArray(null);
    i.useProgram(o.program);
    i.uniform1i(o.at.a, 0);
    i.disable(i.BLEND);
    i.bindFramebuffer(i.FRAMEBUFFER, s[1].fbo);
    i.viewport(0, 0, 1, 1);
    i.bindTexture(i.TEXTURE_2D, s[0].tex);
    i.drawArrays(i.TRIANGLES, 0, 3);
    i.bindTexture(i.TEXTURE_2D, s[1].tex);
    i.enable(i.BLEND);
    i.viewport(0, 0, n, r);
  }
  useShapes({ program: e, at: t }, n) {
    let { gl: r } = this;
    r.useProgram(e);
    r.uniform1i(t.count, n.count);
    r.uniform1i(t.corners, n.corners);
    r.uniform1i(t.stride, n.stride);
    r.uniform1i(t.span, n.span);
  }
  stop(e) {
    this.stopped = e;
    this.options.onStop?.(e);
  }
  link(e, t, n, r) {
    let { gl: i } = this,
      a = i.createProgram();
    for (let [e, r] of [
      [i.VERTEX_SHADER, t],
      [i.FRAGMENT_SHADER, n],
    ]) {
      let t = i.createShader(e);
      i.shaderSource(t, r);
      i.compileShader(t);
      i.attachShader(a, t);
    }
    return (
      r && i.transformFeedbackVaryings(a, r, i.INTERLEAVED_ATTRIBS),
      i.linkProgram(a),
      { pass: e, program: a, at: {} }
    );
  }
  check({ pass: e, program: t, at: n }) {
    let { gl: r } = this;
    if (!r.getProgramParameter(t, r.LINK_STATUS)) {
      let n = r.getAttachedShaders(t).map((e) => r.getShaderInfoLog(e) ?? ""),
        i = e.id ?? (e.into ? "into " + e.into : "picture");
      throw Error(
        "passes[" +
          this.passes.indexOf(e) +
          "] (" +
          i +
          "): this device could not compile the GLSL made from your shader. The lines and names below refer to that shader, not your source: " +
          (n.join("").trim() || r.getProgramInfoLog(t)),
      );
    }
    for (let e = 0; e < r.getProgramParameter(t, r.ACTIVE_UNIFORMS); e++) {
      let i = r.getActiveUniform(t, e).name.replace("[0]", "");
      n[i] = r.getUniformLocation(t, i);
    }
  }
  texture(e, t, n) {
    let { gl: r } = this,
      i = r.createTexture(),
      a = e.float === 32 ? "nearest" : (e.filter ?? "linear"),
      [o, s] =
        e.float === 32
          ? [r.RGBA32F, r.FLOAT]
          : e.float === 16
            ? [r.RGBA16F, r.HALF_FLOAT]
            : [r.RGBA8, r.UNSIGNED_BYTE],
      c = e.wrap === "repeat" ? r.REPEAT : r.CLAMP_TO_EDGE;
    r.bindTexture(r.TEXTURE_2D, i);
    let l = e.data ? new Float32Array(e.data) : null;
    return (
      r.texImage2D(r.TEXTURE_2D, 0, o, t, n, 0, r.RGBA, s, l),
      r.texParameteri(r.TEXTURE_2D, r.TEXTURE_MAG_FILTER, a === "nearest" ? r.NEAREST : r.LINEAR),
      r.texParameteri(
        r.TEXTURE_2D,
        r.TEXTURE_MIN_FILTER,
        a === "nearest" ? r.NEAREST : a === "mipmap" ? r.LINEAR_MIPMAP_LINEAR : r.LINEAR,
      ),
      r.texParameteri(r.TEXTURE_2D, r.TEXTURE_WRAP_S, c),
      r.texParameteri(r.TEXTURE_2D, r.TEXTURE_WRAP_T, c),
      a === "mipmap" && r.generateMipmap(r.TEXTURE_2D),
      i
    );
  }
  target(e, t, n) {
    let { gl: r } = this,
      i = this.texture(e, t, n),
      a = r.createFramebuffer();
    return (
      r.bindFramebuffer(r.FRAMEBUFFER, a),
      r.framebufferTexture2D(r.FRAMEBUFFER, r.COLOR_ATTACHMENT0, r.TEXTURE_2D, i, 0),
      { tex: i, fbo: a }
    );
  }
  free({ tex: e, fbo: t }) {
    this.gl.deleteTexture(e);
    this.gl.deleteFramebuffer(t);
  }
  sides(e) {
    return this.screen.map((t) => Math.max(1, Math.min(4096, Math.round(t * e))));
  }
  fitUnder() {
    let { gl: e, under: t } = this,
      [n, r] = this.sides(this.ratio * this.drawnQuality);
    if (t.w !== n || t.h !== r) {
      this.dropUpload();
      this.under = { ...this.target({}, n, r), w: n, h: r };
      e.bindFramebuffer(e.READ_FRAMEBUFFER, t.fbo);
      e.blitFramebuffer(0, 0, t.w, t.h, 0, 0, n, r, e.COLOR_BUFFER_BIT, e.LINEAR);
      this.free(t);
      this.options.onSize?.(n, r);
    }
  }
  dropUpload() {
    if (this.upload) {
      this.free(this.upload);
    }
    this.upload = void 0;
  }
  fit() {
    let { gl: e } = this,
      t = this.sides(this.ratio * this.drawnQuality);
    this.fitUnder();
    if (this.picture?.w !== t[0] || this.picture.h !== t[1]) {
      if (this.picture) {
        this.free(this.picture);
      }
      this.picture = {
        ...this.target({}, t[0], t[1]),
        w: t[0],
        h: t[1],
        isFresh: !0,
      };
    }
    for (let n of this.passes) {
      if (n.id === void 0) continue;
      let [r, i] = n.size ?? (n.scale === void 0 ? t : this.sides(n.scale)),
        a = this.buffers.get(n.id);
      if (a?.w === r && a.h === i) continue;
      let [o, s] = ["front", "back"].map((t) => {
        let o = this.target(n, r, i);
        return a
          ? (e.bindFramebuffer(e.READ_FRAMEBUFFER, a[t].fbo),
            e.blitFramebuffer(
              0,
              0,
              a.w,
              a.h,
              0,
              0,
              r,
              i,
              e.COLOR_BUFFER_BIT,
              n.float === 32 ? e.NEAREST : e.LINEAR,
            ),
            this.free(a[t]),
            n.filter === "mipmap" &&
              (e.bindTexture(e.TEXTURE_2D, o.tex), e.generateMipmap(e.TEXTURE_2D)),
            o)
          : o;
      });
      this.buffers.set(n.id, {
        pass: n,
        w: r,
        h: i,
        isFresh: !0,
        front: o,
        back: s,
      });
    }
  }
  resize(e, t, n = !1) {
    this.isResizing = n;
    [this.width, this.height] = [e, t];
    let r = Math.max(e / Y, t / X);
    [this.gridWidth, this.gridHeight] = this.options.isHandheld ? [r * Y, r * X] : [e, t];
    this.wake();
  }
  refit({ width: e, height: t, sharpness: n, sharpest: r }, i) {
    this.isNewScreen ||= e !== this.screen[0] || t !== this.screen[1];
    this.screen = [e, t];
    this.fittedTo = void 0;
    this.ratio = Math.min(i, 2, Math.sqrt(32e5 / (e * t)));
    this.most = this.ceiling = Math.min(1, r / this.ratio);
    this.quality = Math.min(this.most, n / this.ratio);
    this.floor = Math.min(this.quality, 0.75 / this.ratio);
    this.drawnQuality = this.solved = this.quality;
    this.startable = 1 / 0;
    this.sizing = void 0;
    this.hasDrawn = !1;
    this.fitUnder();
    this.wake();
  }
  clear() {
    this.isClearDue = !0;
    this.wake();
  }
  begin() {
    let e = this.programs.some(
        ({ pass: e, at: t, keeps: n }) => e.once || t.iFresh || n?.at.iFresh,
      ),
      t = this.isNewScreen || this.options.still || this.time - this.startedAt >= 1;
    if (t && this.isClearDue) {
      for (let { front: e, back: t } of this.buffers.values()) {
        this.free(e);
        this.free(t);
      }
      this.buffers.clear();
      this.clearedAt = this.frame;
      this.isNewScreen = !0;
      this.isClearDue = !1;
      Object.assign(this.goals, this.dueValues);
      this.dueValues = {};
      if (e || this.programs.some(({ at: e, keeps: t }) => e.iFrame || t?.at.iFrame)) {
        this.quality = Math.min(this.quality, this.solved);
      }
    }
    return (
      (t || !e) && (this.drawnQuality = this.quality),
      this.fit(),
      e && (this.isNewScreen || this.picture.isFresh)
        ? (this.started = "size")
        : this.isNewScreen && (this.started = "once"),
      t && !this.isResizing
    );
  }
  setUnderlay(e, t = !1) {
    let { gl: n, under: r } = this,
      { width: i, height: a } = e;
    if (this.upload?.w !== i || this.upload.h !== a) {
      this.dropUpload();
      this.upload = { ...this.target({}, i, a), w: i, h: a };
      this.isSceneNew = !0;
    }
    this.isSceneNew ||= !t;
    n.bindTexture(n.TEXTURE_2D, this.upload.tex);
    n.texSubImage2D(n.TEXTURE_2D, 0, 0, 0, n.RGBA, n.UNSIGNED_BYTE, e);
    e.close();
    n.bindFramebuffer(n.DRAW_FRAMEBUFFER, r.fbo);
    n.bindFramebuffer(n.READ_FRAMEBUFFER, this.upload.fbo);
    n.blitFramebuffer(0, 0, i, a, 0, r.h, r.w, 0, n.COLOR_BUFFER_BIT, n.LINEAR);
    if (i * a > r.w * r.h) {
      this.dropUpload();
    }
    this.wake();
  }
  setValues(e) {
    for (let t in this.goals) {
      if (Number.isFinite(e[t])) {
        (this.isClearDue ? this.dueValues : this.goals)[t] = e[t];
      }
    }
    this.wake();
  }
  setComposer(e, t, n, r) {
    let i = [e / this.width, 1 - (t + r) / this.height, (e + n) / this.width, 1 - t / this.height];
    if (i.join() !== this.composer.join()) {
      this.composer = i;
      this.isComposerNew = !0;
    }
  }
  point(e, t, n, r, i) {
    if (this.options.still) return;
    let a = { x: t / this.width, y: 1 - n / this.height, overUI: +i, rest: 0 },
      o = this.pointers.get(e);
    if (o && o.press === +r) {
      Object.assign(o, a);
    } else {
      this.lift(e);
      if (this.pointers.size === 4) {
        this.pointers.delete(
          ([...this.pointers].find(([, e]) => e.isUp) ?? [...this.pointers][0])[0],
        );
      }
      this.pointers.set(e, {
        ...a,
        px: a.x,
        py: a.y,
        press: +r,
        age: 0,
        ended: 0,
        isUp: !1,
        isNew: !0,
      });
    }
    this.wake();
  }
  lift(e) {
    let t = this.pointers.get(e);
    if (t) {
      t.isUp = !0;
      this.pointers = new Map(
        [...this.pointers].map(([t, n]) => [t === e ? "ended " + this.serial++ : t, n]),
      );
    }
  }
  liftAll() {
    for (let [e, t] of this.pointers) {
      if (!t.isUp) {
        this.lift(e);
      }
    }
  }
  advance(e) {
    this.mouse[3] = -Math.abs(this.mouse[3]);
    let t = !1;
    for (let [n, r] of this.pointers) {
      if (!r.isNew) {
        r.age += e;
        r.rest += e;
        if (r.isUp) {
          r.ended += e;
        }
      }
      if (r.ended > 1) {
        this.pointers.delete(n);
      } else {
        if (!r.press && !r.isUp && r.rest > 0.5) {
          this.lift(n);
        }
      }
      if (r.press && r.ended === 0) {
        t = !0;
        this.mouse[0] = r.x;
        this.mouse[1] = r.y;
        if (r.isNew) {
          [this.mouse[2], this.mouse[3]] = [r.x, r.y];
        }
      }
    }
    if (!t) {
      this.mouse[2] = -Math.abs(this.mouse[2]);
    }
    for (let t in this.goals)
      this.values[t] += (this.goals[t] - this.values[t]) * (1 - Math.exp(-e / 0.3));
  }
  draw(e, t = this.begin()) {
    let { gl: n } = this,
      r = new Set();
    this.advance(e);
    n.bindFramebuffer(n.FRAMEBUFFER, this.picture.fbo);
    n.clear(n.COLOR_BUFFER_BIT);
    let i = [...this.pointers.values()],
      a = new Float32Array(16),
      o = new Float32Array(16);
    i.forEach((e, t) => {
      a.set([e.x, e.y, e.px, e.py], t * 4);
      o.set([e.age, e.press, e.overUI, e.ended], t * 4);
    });
    for (let s of this.programs) {
      let { pass: c, keeps: l, shapes: u } = s,
        d = l ? [s, l] : [s],
        f = this.buffers.get(c.into ?? c.id ?? ""),
        { w: p, h: m } = f ?? this.picture,
        h = this.isNewScreen || (f ?? this.picture).isFresh;
      if (c.once) {
        let e = (this.isComposerNew && s.at.iComposer) || (this.isSceneNew && s.at.iScene);
        if (!h && !(t && e) && !c.samples?.some((e) => r.has(e))) continue;
        r.add(c.id);
        this.started ??= "once";
      }
      n.viewport(0, 0, p, m);
      for (let { program: t, at: r } of d) {
        n.useProgram(t);
        n.uniform1i(r.loopTurnsMost, Math.min(65536, bn / (p * m * (c.repeat ?? 1))));
        n.uniform3f(r.iResolution, p, m, 1);
        n.uniform2fv(r.iScreen, this.screen);
        n.uniform4f(
          r.iMouse,
          this.mouse[0] * p,
          this.mouse[1] * m,
          this.mouse[2] * p,
          this.mouse[3] * m,
        );
        n.uniform4fv(r.iComposer, this.composer);
        n.uniform1f(r.iTime, this.time);
        n.uniform1f(r.iTimeDelta, e);
        n.uniform1f(r.iStill, +!!this.options.still);
        n.uniform1i(r.iFrame, this.frame - this.clearedAt);
        n.uniform1i(r.iFresh, +h);
        n.uniform1i(r.iPointerCount, i.length);
        n.uniform4fv(r.iPointer, a);
        n.uniform4fv(r.iPointerInfo, o);
        for (let e in this.values) n.uniform1f(r[e], this.values[e]);
        c.samples?.forEach((e, t) => n.uniform1i(r[e], 1 + t));
      }
      let g = Math.min(8, ((c.cover ?? 0) * 1.0625 * ln) / (this.screen[0] * this.screen[1]));
      if (c.into) {
        n.enable(n.BLEND);
      } else {
        n.disable(n.BLEND);
      }
      for (let e = 0; e < (c.repeat ?? 1); e++) {
        let t = f ? (c.into ? f.front : f.back) : this.picture;
        c.samples?.forEach((e, r) => {
          let i = this.buffers.get(e);
          n.activeTexture(n.TEXTURE0 + 0 + 1 + r);
          n.bindTexture(n.TEXTURE_2D, (i ? (i.front === t ? i.back : i.front) : this.under).tex);
        });
        for (let { program: t, at: r } of d) {
          n.useProgram(t);
          n.uniform1i(r.iRepeat, e);
        }
        if ((n.bindFramebuffer(n.FRAMEBUFFER, t.fbo), u)) {
          if (c.clear && e === 0) {
            n.clear(n.COLOR_BUFFER_BIT);
          }
          this.keep(c, u, p, m);
          n.blendFunc(n.ONE, c.blend === "add" ? n.ONE : n.ONE_MINUS_SRC_ALPHA);
          this.useShapes(s, u);
          n.uniform1i(s.at.Covered, 0);
          n.uniform1f(s.at.most, g * this.coverKept);
          n.bindFramebuffer(n.FRAMEBUFFER, t.fbo);
          n.bindVertexArray(u.toDraw);
          let { corners: r, length: i, span: a } = u;
          if (a) {
            n.drawElements(n.TRIANGLES, u.order, n.UNSIGNED_INT, 0);
          } else {
            n.drawArrays([n.POINTS, n.LINES, n.TRIANGLES][r - 1], 0, i * r);
          }
          n.bindVertexArray(null);
        } else {
          n.drawArrays(n.TRIANGLES, 0, 3);
          if (f) {
            [f.front, f.back] = [f.back, f.front];
          }
        }
      }
      if (f?.pass.filter === "mipmap") {
        n.bindTexture(n.TEXTURE_2D, f.front.tex);
        n.generateMipmap(n.TEXTURE_2D);
      }
    }
    for (let e of i) [e.px, e.py, e.isNew] = [e.x, e.y, !1];
    for (let e of [this.picture, ...this.buffers.values()]) e.isFresh = !1;
    if (t) {
      this.isComposerNew = this.isSceneNew = !1;
    }
    if (this.started) {
      this.startedAt = this.time;
    }
    this.isNewScreen = !1;
    this.time += e;
    this.frame++;
  }
  measure() {
    let { gl: e } = this,
      t = this.picture,
      [n, r] = this.frame % Math.round(0.5 / this.beat) ? this.shrunk : this.shrunk.reverse(),
      i = ({ program: t, at: n }, r, i, a, o, s, c) => {
        e.useProgram(t);
        e.bindFramebuffer(e.FRAMEBUFFER, r.fbo);
        e.viewport(0, 0, i, a);
        e.uniform2fv(n.span, c);
        e.uniform3fv(n.ground, this.options.ground ?? [0, 0, 0]);
        [o?.tex, s?.tex, this.dice].forEach((t, r) => {
          e.activeTexture(e.TEXTURE0 + r);
          e.bindTexture(e.TEXTURE_2D, t ?? null);
          e.uniform1i(n[["a", "b", "dice"][r]], r);
        });
        e.drawArrays(e.TRIANGLES, 0, 3);
      };
    e.enable(e.BLEND);
    e.blendFunc(e.ONE_MINUS_DST_ALPHA, e.ONE);
    i(this.behind, t, t.w, t.h, null, this.under, [t.w, t.h]);
    e.disable(e.BLEND);
    i(this.shrink, n, Y * 4, hn, t, null, [
      this.width / this.gridWidth,
      this.height / this.gridHeight,
    ]);
    i(this.toGrid, this.gridTarget, Y, X * 6, n, r, [1, 1]);
    e.bindBuffer(e.PIXEL_PACK_BUFFER, this.gridBuffer);
    e.readPixels(0, 0, Y, X * 6, e.RGBA, e.UNSIGNED_BYTE, 0);
    let [a, o] = (this.fittedTo ??= [this.width, this.height]),
      s = this.options.isHandheld ? vn : 1,
      c = Math.max(12 / s, a / 240, o / 150),
      l = Math.min(150, Math.ceil(o / c)),
      u = Math.min(240, Math.ceil(a / c));
    this.pointFit = [u, l, c * s];
    i(this.toPoints, this.pointTarget, u, l, t, null, [(c * t.w) / a, (c * t.h) / o]);
    e.readPixels(0, 0, 240, l, e.RGBA, e.UNSIGNED_BYTE, mn);
    e.bindBuffer(e.PIXEL_PACK_BUFFER, null);
  }
  present(e, t) {
    let { gl: n, canvas: r, options: i, read: a, points: o, pointFit: s } = this,
      c = a.subarray(0, mn),
      l = mn + 240 * s[1] * 4;
    n.bindBuffer(n.PIXEL_PACK_BUFFER, this.gridBuffer);
    n.getBufferSubData(n.PIXEL_PACK_BUFFER, 0, a, 0, l);
    n.bindBuffer(n.PIXEL_PACK_BUFFER, null);
    let u = !1;
    for (let e = 3; e < c.length; e += 4) {
      u ||= c[e] > 0;
      c[e] = 255;
    }
    let d = i.isHandheld ? vn : 1,
      f = performance.now(),
      p = Array.from({ length: 6 }, (e, t) => c.subarray(t * pn, (t + 1) * pn)),
      m = p
        .map((e, n) => i.isFlashing?.(e, t, this.gridWidth * d, this.gridHeight * d, n))
        .includes(!0),
      h = o.count(a.subarray(mn), t, ...s);
    if (((this.countMs = performance.now() - f), h || m)) {
      i.onHeld?.();
      this.held += m || !o.last.isQuick ? e : 0;
      if (this.held > (i.mostHeld ?? 3)) {
        this.stop("flash");
      }
      return;
    }
    if (
      ((this.held = Math.max(0, this.held - e / 10)),
      (this.calm = u || this.pointers.size > 0 ? 0 : this.calm + 1),
      this.calm > 90)
    )
      return;
    let { w: g, h: _, fbo: v } = this.picture;
    if (r.width !== g || r.height !== _) {
      [r.width, r.height] = [g, _];
    }
    n.bindFramebuffer(n.FRAMEBUFFER, null);
    n.clear(n.COLOR_BUFFER_BIT);
    n.bindFramebuffer(n.READ_FRAMEBUFFER, v);
    n.blitFramebuffer(0, 0, g, _, 0, 0, g, _, n.COLOR_BUFFER_BIT, n.NEAREST);
    o.show();
    if (!this.hasDrawn) {
      i.onDrawn?.();
    }
    this.hasDrawn = !0;
    i.onShown?.(p[0], t);
  }
  step(e = this.beat, t = this.time * 1e3) {
    if (!(this.stopped || !this.isBuilt)) {
      if (this.options.still) {
        for (let t = 1; t < 90; t++) this.draw(e);
        this.quality = this.most;
      }
      this.draw(e);
      this.measure();
      this.present(e, t);
      this.started = void 0;
    }
  }
  adapt(e, t) {
    let { started: n } = this;
    if (((this.started = void 0), this.frame < 8))
      return ((this.startMs += t), this.startMs > 3200 ? this.stop("slow") : void 0);
    if (this.options.isHandheld ? t > 12 : t > 9 || e > this.pace * 1.6) {
      this.late++;
    }
    let { floor: r, most: i } = this,
      a = (this.gpuMs * dn) / this.beat,
      o = !this.timer || a > 14,
      s = (n && e < 0.5) || t > 100 || (o && this.quality <= r && e > this.beat * 2.5 && e < 0.5);
    if (
      ((this.slowMs = s
        ? this.slowMs + Math.max(kn(t), e * 1e3)
        : Math.max(0, this.slowMs - e * 500)),
      this.slowMs > _n)
    )
      return this.stop("slow");
    if (n === "size") {
      let e = t + (this.options.isHandheld ? 0 : this.beat * 1e3);
      this.sizing = { quality: this.drawnQuality, ms: e, frame: this.frame };
    }
    if ((this.capStarts(), this.frame % 20 > 0)) return;
    if (this.quality !== this.drawnQuality || this.sizing) {
      this.late = 0;
      return;
    }
    let c = !this.timer || a > 4.2;
    if (((this.late > 3 && c) || a > 7) && this.quality > r) {
      this.ceiling = this.quality * 0.9;
      this.quality = Math.max(r, this.quality * 0.8);
      this.startedAt = -1 / 0;
    } else if (this.late === 0 && a < 7 * 0.7) {
      this.ceiling = Math.min(i, this.ceiling * 1.002);
      let e = Math.min(this.ceiling, this.startable);
      if (e === i || e > this.quality * 1.1) {
        this.quality = Math.min(e, this.quality * 1.25);
      }
    }
    this.late = 0;
  }
  capStarts() {
    let { gl: e, timer: t, sizing: n } = this;
    if (!n) return;
    let r = t && e.getQueryParameter(t.start, e.QUERY_RESULT_AVAILABLE);
    if (t && !r && this.frame - n.frame < 4) return;
    this.sizing = void 0;
    let i = r ? e.getQueryParameter(t.start, e.QUERY_RESULT) / 1e6 : 0,
      a = Math.min(n.ms, i || 1 / 0);
    this.startable = Math.max(this.solved, n.quality * Math.sqrt(150 / a));
    if (this.quality > this.startable) {
      this.ceiling = this.quality = Math.max(this.solved, this.startable * 0.9);
    }
  }
  submit(e) {
    let { gl: t, timer: n } = this;
    if (n && this.isTiming && t.getQueryParameter(n.query, t.QUERY_RESULT_AVAILABLE)) {
      this.gpuMs += (t.getQueryParameter(n.query, t.QUERY_RESULT) / 1e6 - this.gpuMs) * 0.2;
      this.isTiming = !1;
    }
    let r = this.begin(),
      i = this.picture.isFresh || this.started || (r && (this.isComposerNew || this.isSceneNew)),
      a = n && !this.isTiming && this.frame > 8 && !i,
      o =
        this.started === "size" && (this.isNewScreen || this.picture.isFresh)
          ? n?.start
          : a
            ? n.query
            : void 0;
    if (n && o) {
      t.beginQuery(n.target, o);
    }
    this.draw(e, r);
    this.measure();
    if (n && o) {
      t.endQuery(n.target);
    }
    this.isTiming ||= !!a;
    t.flush();
  }
  setStill(e) {
    this.options = { ...this.options, still: e };
    this.pointers.clear();
    this.wake();
  }
  get isAsleep() {
    return this.request === 0;
  }
  setPaused(e) {
    this.isPaused = e;
    this.liftAll();
    this.wake();
  }
  wake() {
    this.calm = 0;
    this.resume();
  }
  resume() {
    clearTimeout(this.nap);
    if (!(this.request || this.options.manual)) {
      this.last = 0;
      this.request = requestAnimationFrame(this.tick);
    }
  }
  async drain() {
    let { gl: e } = this;
    this.isPaused = !0;
    await this.ready.catch(() => void 0);
    let t = performance.now();
    e.bindFramebuffer(e.FRAMEBUFFER, this.gridTarget.fbo);
    e.readPixels(0, 0, 1, 1, e.RGBA, e.UNSIGNED_BYTE, new Uint8Array(4));
    let n = performance.now() - t;
    if (e.isContextLost()) {
      this.stop("lost");
    } else {
      if (this.frame < 8) {
        if (n > 3200) {
          this.stop("slow");
        }
      } else {
        if (n > 400) {
          this.slowMs += kn(n);
          if (this.slowMs > _n) {
            this.stop("slow");
          }
        }
      }
    }
    for (let { front: e, back: t } of this.buffers.values()) {
      this.free(e);
      this.free(t);
    }
    return this.stopped ? void 0 : { held: this.held, slowMs: this.slowMs };
  }
  dispose() {
    this.stopped = "lost";
    clearTimeout(this.nap);
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
};
const jn = 2048;
function Mn() {
  let e = probeCanvas().getContext("webgl2", {
    powerPreference: "low-power",
  });
  if (e === null) return "weak";
  let t = e.createProgram();
  for (let [n, r] of [
    [e.VERTEX_SHADER, Cn],
    [
      e.FRAGMENT_SHADER,
      `#version 300 es
precision highp float; uniform highp sampler2D a; out vec4 color;
void main() {
  color = texelFetch(a, ivec2(gl_FragCoord.xy), 0) + gl_FragCoord.xyxy * vec4(.1583, .1267, .0841, .1709);
  for (int i = 0; i < 12; i++) color = fract(color.yzwx * 7.31 + color);
}`,
    ],
  ]) {
    let i = e.createShader(n);
    e.shaderSource(i, r);
    e.compileShader(i);
    e.attachShader(t, i);
  }
  e.linkProgram(t);
  e.useProgram(t);
  e.viewport(0, 0, jn, jn);
  let n = [0, 1].map(() => {
      let [t, n] = [e.createTexture(), e.createFramebuffer()];
      return (
        e.bindTexture(e.TEXTURE_2D, t),
        e.texStorage2D(e.TEXTURE_2D, 1, e.RGBA8, jn, jn),
        e.bindFramebuffer(e.FRAMEBUFFER, n),
        e.framebufferTexture2D(e.FRAMEBUFFER, e.COLOR_ATTACHMENT0, e.TEXTURE_2D, t, 0),
        { tex: t, fbo: n }
      );
    }),
    r = (t) => {
      let r = performance.now();
      for (let r = 0; r < t; r++) {
        e.bindTexture(e.TEXTURE_2D, n[r % 2].tex);
        e.bindFramebuffer(e.FRAMEBUFFER, n[1 - (r % 2)].fbo);
        e.invalidateFramebuffer(e.FRAMEBUFFER, [e.COLOR_ATTACHMENT0]);
        e.drawArrays(e.TRIANGLES, 0, 3);
      }
      return (
        e.readPixels(0, 0, 1, 1, e.RGBA, e.UNSIGNED_BYTE, new Uint8Array(4)), performance.now() - r
      );
    };
  r(1);
  let i = r(1),
    a = i * 8 >= 100,
    o = !1;
  for (; !a && !o && i < 100;) {
    let e = r(8);
    i += e;
    o = e <= 17.672000853333333;
  }
  let s = e.getError() !== e.NO_ERROR || e.isContextLost();
  return (e.getExtension("WEBGL_lose_context")?.loseContext(), s ? "weak" : o ? "fast" : "unsure");
}
function Nn(e, t, n) {
  let r = 2 ** Math.ceil(Math.log2((n - t) / 1024));
  return Math.min(n, Math.max(t, Math.round(e / r) * r || 0));
}
function Pn(e) {
  let t = Kt(e.ir);
  if ("refused" in t) return t.refused;
  let n = {},
    r = t.bits,
    i = (e) => {
      let i = 0;
      t.values.forEach(([t, r], a) => {
        let o = Array.isArray(e) ? e[a] : void 0,
          s = n[`v${a}`],
          c = typeof o == "number" && Number.isFinite(o) ? Nn(o, t, r) : (s ?? t);
        i += c === s ? 0 : 10;
        n[`v${a}`] = c;
      });
      let a = i > 0 && r + i > O.bits;
      return ((r = (a ? t.bits : r) + i), { values: n, isSpent: a });
    };
  return (
    i(e.values),
    {
      emitted: () => ({ ...cn(t), values: n }),
      fitFor: (e, n, r, i) => {
        let a = un(e, n),
          o = { width: e * a, height: n * a },
          s = tn(t, [o.width, o.height], e * n);
        if (s.verdict === "refused") return s.reason ?? "too slow at this size";
        let c = r ?? (s.verdict === "fast" ? i() : void 0);
        if (s.verdict === "fast" && c !== "fast") return "needs a fast GPU";
        let l = c === "weak" ? 0 : 1,
          u = s.passes.reduce((e, t) => e + t.startMs[l], 0);
        return {
          ...o,
          sharpness: s.sharpness[+(c === "fast")],
          sharpest: Math.min(s.sharpestInMemory, s.sharpness[l] * Math.sqrt(Math.max(1, 150 / u))),
        };
      },
      take: i,
    }
  );
}
const Z = 2560;
function Fn(e) {
  let t = new Float64Array(Z).fill(NaN),
    n = new Float64Array(Z),
    r = new Uint8Array(Z),
    i = new Int8Array(Z);
  return {
    extremes: t,
    moves: i,
    step(a, o, s) {
      if ((Number.isNaN(t[a]) && (t[a] = n[a] = o), i[a] === 0 && o !== t[a])) {
        let e = Math.min(o, t[a], n[a]),
          r = Math.max(o, t[a], n[a]),
          i = o - e > r - o;
        t[a] = i ? e : r;
        n[a] = i ? r : e;
      }
      let c = o > t[a] ? 1 : -1,
        l = c !== i[a] && e(t[a], o, r[a], s);
      return (l || c === i[a] ? ((t[a] = o), (r[a] = s), (i[a] = c)) : (r[a] |= s), l);
    },
  };
}
function In(e, t, n, r) {
  let i = t - r * 65;
  return (e[t] - e[t - n] - e[i] + e[i - n]) / (n * r);
}
function Ln(e, t, n) {
  e.copyWithin(t + 1, t, t + 6);
  e[t] = n;
}
function Rn(e, t) {
  let n = Fn(e),
    [r, i] = [0, 1].map(() => Fn((t, n) => e(0, Math.abs(n - t), 1, 1))),
    a = i.extremes.slice(),
    o = i.moves.slice(),
    s = new Float64Array(Z).fill(-1 / 0),
    [c, l] = [0, 1].map(() => Float64Array.from({ length: Z * 7 }, (e, n) => (n % 7 ? -1 / 0 : t))),
    u = new Float64Array(2665),
    d = new Float64Array(2665),
    f = [],
    [p, m] = [0, 0];
  return (e, t, h, g, _, v) => {
    let y = !1;
    if (v) {
      f.forEach((e) => Ln(l, e, p));
      a.set(i.extremes);
      o.set(i.moves);
    } else {
      i.extremes.set(a);
      i.moves.set(o);
    }
    if (m !== g * 64 + _) {
      m = g * 64 + _;
      [r.extremes, i.extremes, a].forEach((e) => e.fill(NaN));
      [r.moves, i.moves, o].forEach((e) => e.fill(0));
    }
    [f.length, p] = [0, h];
    for (let a = 0, o = 0; a < 40; a++)
      for (let p = 0; p < 64; p++, o++) {
        let m = (a + 1) * 65 + p + 1,
          v = m - 65;
        if (
          (n.step(o, e[o], t[o]) && (s[o] = h),
          (u[m] = e[o] + u[m - 1] + u[v] - u[v - 1]),
          (d[m] = +(h - s[o] < 975) + d[m - 1] + d[v] - d[v - 1]),
          a + 1 >= _ && p + 1 >= g)
        ) {
          let e = In(u, m, g, _),
            t = o * 7,
            n = -1 / 0;
          if (i.step(o, e, 0)) {
            f.push(t);
            n = l[t + 6 - 1];
          }
          if (r.step(o, e, 0)) {
            Ln(c, t, h);
          }
          y ||= h - Math.max(n, c[t + 6]) < 975 && In(d, m, g, _) > 0.25;
        }
      }
    return y;
  };
}
function zn(e, t, n) {
  return Math.max(1, Math.min(Math.floor(n / 3), Math.round((e * n) / t)));
}
function Bn(e) {
  let n = h(e),
    i = [],
    a = [],
    [o, l] = [0, 1].map(() => new Float64Array(Z)),
    u = new Uint8Array(Z),
    d = !0;
  return {
    hold: () => {
      n.hold();
      d = !1;
    },
    count: (f, p, m, h, g) => {
      let _ = zn(341, m, 64),
        v = zn(256, h, 40),
        y = n.count(f, p, m, h, g);
      return (
        [t, ...g].forEach((t, n) => {
          for (let e = 0, n = 0; e < Z; e++, n += 4) {
            let i = r[t[f[n] * 4]],
              a = r[t[f[n + 1] * 4 + 1]],
              s = r[t[f[n + 2] * 4 + 2]];
            o[e] = 0.2126 * i + 0.7152 * a + 0.0722 * s;
            l[e] = Math.max(0, (i - a - s) * 320);
            u[e] = +(i > 0 && i >= 0.8 * (i + a + s));
          }
          let [m, h] = (i[n] ??= [Rn(s, e), Rn(c, e)]);
          a[n] = u.includes(1) ? p : (a[n] ?? p);
          y = m(o, u, p, _, v, d) || y;
          if (p - a[n] < 975) {
            y = h(l, u, p, _, v, d) || y;
          }
        }),
        (d = !0),
        y
      );
    },
  };
}
function probeCanvas() {
  if (typeof OffscreenCanvas == "function") return new OffscreenCanvas(1, 1);
  let e = document.createElement("canvas");
  return ((e.width = e.height = 1), e);
}
export function compileShaderIr(e) {
  let t = Kt(e);
  return "refused" in t ? t : cn(t);
}
export function createBackdropEngine(post) {
  const Vn = [];
  let Hn = [],
    Q = null,
    Un = null,
    Wn,
    Gn,
    Kn = "",
    qn = !1,
    Jn = -1 / 0;
  function Yn(e) {
    post(e);
  }
  function Xn(e, t) {
    if (qn && t - Jn >= 60) {
      Jn = t;
      Yn(new ImageData(new Uint8ClampedArray(e), 64));
    }
  }
  function Zn(e, t = "refused") {
    console.warn("Backdrop shader not played:", e);
    Yn(Q?.gl.isContextLost() ? "lost" : t);
  }
  function Qn() {
    return ((Wn ??= Mn()), Yn(Wn), Wn === "fast" ? "fast" : "weak");
  }
  function $n({ width: e, height: t, ratio: n, isPictured: r }) {
    let i = [Math.round(e), Math.round(t), n].join();
    if (Un === null || i === Kn || (Kn && !r)) return;
    Kn = i;
    let a = Wn === "unsure" ? void 0 : Wn,
      o = Un.shader.fitFor(e, t, a, Qn);
    if (typeof o == "string") {
      Zn(o, "unfit");
      return;
    }
    if (Q === null) {
      Q = new An(Un.canvas, Un.shader.emitted(), {
        isFlashing: (e, t, n, r, i) =>
          (Vn[i] ??= (fn.includes(i) ? Bn : h)(t + 500)).count(e, t, n, r, i < 2 ? Hn : []),
        mostHeld: 3,
        fadeMs: 500,
        carried: Gn,
        onDrawn: () => Yn("drawn"),
        onShown: Xn,
        onHeld: () => Vn.forEach((e) => e.hold()),
        onSize: (e, t) => Yn([e, t]),
        onStop: Yn,
      });
      Q.setPaused(!0);
      Q.ready.catch(Zn);
    }
    Q.refit(o, (n * e) / o.width);
    Yn("fit");
  }
  function er(e) {
    switch (e.kind) {
      case "start": {
        Gn = e.carried;
        let t = Pn(e.shader);
        if (typeof t == "string") {
          Zn(t);
          return;
        }
        Un = { canvas: e.canvas, shader: t };
        Wn = e.gpu;
        qn = e.isFrosted;
        return;
      }
      case "gpu":
        Wn = e.gpu;
        Kn = "";
        return;
      case "stage": {
        let { width: t, height: n, isPictured: r, composer: i } = e.stage;
        Hn = e.stage.veils;
        $n(e.stage);
        Q?.resize(t, n, !r);
        if (i !== void 0) {
          Q?.setComposer(...i);
        }
        return;
      }
      case "pause":
        Q?.setPaused(e.isPaused);
        return;
      case "underlay":
        Q?.setUnderlay(e.picture, e.isMoving);
        return;
      case "values": {
        let t = Un?.shader.take(e.values);
        if (t?.isSpent) {
          Q?.clear();
        }
        Q?.setValues(t?.values ?? {});
        return;
      }
      case "point":
        Q?.point(e.id, e.x, e.y, e.isPressed, e.isOverApp);
        return;
      case "lift":
        if (e.id === void 0) {
          Q?.liftAll();
        } else {
          Q?.lift(e.id);
        }
        return;
      case "part":
        Promise.resolve(Q?.drain() ?? Gn).then((e) => Yn({ carried: e }));
    }
  }
  return (e) => {
    try {
      er(e);
    } catch (e) {
      Zn(e);
    }
  };
}
