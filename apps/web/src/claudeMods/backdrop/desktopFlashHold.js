// Ported from Claude Desktop 7.37095.0 (pretty/c2719cf1b-BsXEVHH6.js `Ob` to `nS`): the hold that
// admits a moving backdrop's frames only while they stay under the flash limits, and `nS`, which
// ties it to the backdrop layer. Re-port, never hand-edit. Changes: shimmed imports, the unused
// theme-change `tS` cut. Types: the .d.ts.
import {
  covers as wn,
  levels as gn,
  resizeObserverOf as V,
  smallGrid as Sn,
  windowOf as J,
} from "./desktopBackdropShared.js";
var Ob = Float64Array.from({ length: 256 }, (e, t) => {
  let n = t / 255;
  return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
});
function kb(e, t) {
  return Math.max(e + 666.6666666666666, t + 1e3) - 10;
}
function Ab(e, t) {
  return Math.abs(t - e) >= 0.1 && Math.min(e, t) < 0.8;
}
function jb(e, t, n, r) {
  return Math.abs(t - e) > 20 && n + r > 0;
}
var Mb = 1e3,
  Nb = 0.04,
  Pb = 2 ** Math.ceil(Math.log2(32)),
  Fb = Pb - 1,
  Ib = 0.5,
  Lb = 0.2,
  [Rb, zb] = [25, 29],
  Bb = zb + 1;
function Vb(e) {
  let t = Ob[e & 255],
    n = Ob[(e >> 8) & 255],
    r = Ob[(e >> 16) & 255];
  return (
    Math.round((0.2126 * t + 0.7152 * n + 0.0722 * r) * 255) |
    (t > 0 && t >= 0.8 * (t + n + r) ? 256 : 0) |
    (Math.round(Math.max(0, t - n - r) * 127) << 9)
  );
}
function Hb(e, t) {
  return Ab((e & 255) / 255, (t & 255) / 255);
}
function Ub(e, t) {
  return jb(((e >> 9) * 320) / 127, ((t >> 9) * 320) / 127, e & 256, t & 256);
}
function Wb(e) {
  return Math.round(Ob[e & 255] * 255) | (Math.round(Ob[(e >> 16) & 255] * 127) << 9);
}
function Gb(e, t) {
  return Math.abs((e & 255) - (t & 255)) >= Lb * 255;
}
function Kb(e, t) {
  return Math.abs((e >> 9) - (t >> 9)) >= Lb * 127;
}
function qb(e, t) {
  return Gb(e, t) || Kb(e, t);
}
function Jb(e, t, n, r, i) {
  let a = Math.abs(e - n) - i;
  return a <= 0 || ((n - t) * (r - n) > 0 && a <= Math.min(Math.abs(n - t), Math.abs(r - n)) * 1);
}
function Yb(e = -1 / 0, t = 240, n = 150, r = !1, i = -1, a = 0) {
  let o = t * n,
    s = Math.ceil(t / 3),
    c = Math.ceil(n / 3),
    l = s * c,
    u = {
      back: 0,
      lag: 0,
      backSix: 0,
      share: 0,
      beats: 0,
      past: 0,
      isQuick: !1,
    },
    d = new Uint32Array(o),
    f = new Uint16Array(o),
    p = new Uint16Array(o),
    m = new Uint16Array(o * Pb),
    h = new Uint16Array(o * Pb),
    g = new Float64Array(Pb).fill(-1 / 0),
    _ = new Uint16Array(o * 4),
    v = new Int8Array(o * 4),
    y = new Uint16Array(o * 2),
    b = new Float64Array(o * 4 * 6).fill(-1 / 0),
    x = new Float64Array(l * 4 * 2 * 7).fill(-1 / 0),
    S = new Int32Array(o),
    C = new Float64Array(o * +r).fill(-1 / 0),
    w = new Uint8Array(o),
    T = new Uint32Array(o),
    E = a > 0,
    D = new Uint8Array(o),
    O = new Uint8Array(l * (Bb + 21 * E)),
    k = new Uint8Array(Bb),
    A = new Int32Array((s + 1) * (c + 1)),
    [j, M, N, P] = [0, 0, 0, 0],
    [F, I, L] = [-1 / 0, -1 / 0, -1 / 0];
  function R(e, t, n) {
    let r = _[e] & n,
      i = y[e >> 1] & n,
      a = Math.min(t, r, i),
      o = Math.max(t, r, i),
      s = t - a > o - t;
    _[e] += (s ? a : o) - r;
    y[e >> 1] += (s ? o : a) - i;
  }
  function z(e, t, n, i, a = m) {
    if (v[e] === 0 && (t ^ _[e]) & n) {
      R(e, t & n, n);
    }
    let o = (t & n) > (_[e] & n) ? 1 : -1,
      s = o !== v[e] && i(_[e], t),
      c = Math.floor(e / 4) * Pb,
      l = r && v[e] === 0 && (j <= 3 || ((a[c + ((j - 1) & Fb)] ^ _[e]) & n) !== 0),
      u = l && (j > Pb || ((a[c + 1] ^ _[e]) & n) === 0);
    return (
      s || o === v[e]
        ? ((_[e] = t | (s || o < 0 ? 0 : _[e] & 256)), (v[e] = o))
        : (_[e] |= t & 256),
      s && l && (b[e * 6] -= 333.3333333333333),
      s && !u
    );
  }
  function B(e, t, n, r = m) {
    let i = r[t + ((j - n) & Fb)];
    if (i === e) return !0;
    let a = r[t + ((j - n - 1) & Fb)],
      o = r[t + ((j - n + 1) & Fb)];
    return (
      Jb(e & 255, a & 255, i & 255, o & 255, Nb * 255) &&
      Jb(e >> 9, a >> 9, i >> 9, o >> 9, Nb * 127)
    );
  }
  function ee(e) {
    let [t, n] = [e * Pb, w[e]],
      r = t + ((j - n) & Fb),
      [i, a] = [f[e], p[e]],
      [o, s] = [m[r], h[r]],
      c = 0;
    for (let e = n * 2; e <= 20; e++) {
      if (B(i, t, e) && B(o, t, n + e) && B(s, t, n + e, h) && B(a, t, e, h)) {
        c |= 1 << e;
      }
    }
    T[e] = c;
  }
  function V(e, t, n) {
    O[n * l + t]++;
    k[n] = 1;
    if (D[e]) {
      O[(Bb + n) * l + t]++;
    }
  }
  function H(e, t, n) {
    let r = e * Pb,
      [i, a] = [f[e], p[e]],
      o = j - S[e] + w[e],
      s = o > 10 ? 0 : T[e] & -(1 << (o * 2));
    for (let o = (j - S[e] + 1) * 2; o < n * 2 + 2 && o <= 20; o++) {
      let n = o >> 1,
        c = m[r + ((j - n) & Fb)],
        l = h[r + ((j - n) & Fb)];
      if (
        (c !== i || l !== a) &&
        B(i, r, o) &&
        B(c, r, n + o) &&
        (Hb(c, i) || Ub(c, i) || (qb(l, a) && B(a, r, o, h) && B(l, r, n + o, h)))
      ) {
        V(e, t, o);
        s &= ~(1 << o);
      }
    }
    for (; s; s &= s - 1) {
      let o = 31 - Math.clz32(s & -s);
      if (o < n * 2 + 2 && B(i, r, o) && B(a, r, o, h)) {
        V(e, t, o);
      }
    }
  }
  function U(e, t, n, i) {
    let o = (e * 4 + t) * 6,
      s = b[o + 6 - 1];
    if (
      (r && (C[e] = Math.max(C[e], kb(-1 / 0, s))),
      P - b[o + 1] < 325 && i < (r ? kb(b[o + 6 - 3], s) : s + 975))
    )
      for (
        S[e] = j, D[e] = +(i - b[o + 6 - 2] < a), w[e] = 1;
        w[e] <= 10 && g[(j - w[e] - +r) & Fb] > b[o];
      )
        w[e]++;
    for (let e = o + 6 - 1; e > o; e--) b[e] = b[e - 1];
    b[o] = P;
    O[(21 + t) * l + n]++;
    k[21 + t] = 1;
  }
  function te(e, t, n) {
    let i = (e * 2 + +n) * 7,
      a = 1;
    if (!n || x[i] <= N) {
      x.copyWithin(i + 1, i, i + 6);
    }
    x[i] = P;
    let o = n && t - I < Mb * 3 ? 995 : 975;
    for (; a <= 6 && t - x[i + a] < o;) a++;
    u.beats = Math.max(u.beats, a);
    F = Math.max(F, r ? kb(x[i + 6 - 2], x[i + 6]) : x[i + 6] + o);
    let s = x[i + 1];
    if (!n && t - s < 75 && s !== L) {
      I = t + 75;
    }
  }
  return {
    last: u,
    count: (n, a, c, v, w) => {
      let T = new Uint32Array(n.buffer, n.byteOffset, o),
        D = M !== j,
        R = 0;
      for (
        j === 0 &&
          ((L = a + e),
          b.forEach((e, t) => {
            if (t % 6 == 0 && (i >> ((t / 6) % 4)) & 1) {
              b[t] = L;
            }
          }),
          x.forEach((e, t) => r || t % 14 || (x[t] = L))),
          P = r && j > 0 ? g[j & Fb] : a,
          g[++j & Fb] = a,
          O.fill(0),
          k.fill(0);
        R < 10 && a - g[(j - (R + 1) * 3) & Fb] < 500;
      )
        R++;
      for (let e = 0; e < v; e++)
        for (let n = 0; n < c; n++) {
          let i = e * t + n,
            o = Math.floor(e / 3) * s + Math.floor(n / 3);
          if (T[i] !== d[i]) {
            let e = (f[i] = Vb(T[i])),
              t = Wb(T[i]),
              n = t ^ p[i],
              r = i * 4;
            if (d[i] === 0) {
              _[r] = _[r + 1] = y[i * 2] = e;
              _[r + 2] = _[r + 3] = t;
              y[i * 2 + 1] = t;
            }
            d[i] = T[i];
            p[i] = t;
            if (z(r, e, 255, Hb)) {
              U(i, 0, o, a);
            }
            if (z(r + 1, e, -512, Ub)) {
              U(i, 1, o, a);
            }
            if (n & 255 && z(r + 2, t, 255, Gb, h)) {
              U(i, 2, o, a);
            }
            if (n & -512 && z(r + 3, t, -512, Kb, h)) {
              U(i, 3, o, a);
            }
          }
          for (let e = 0; D && e < 4; e++) {
            let t = b[(i * 4 + e) * 6];
            O[(Rb + e) * l + o] += +(t > N && t !== L);
          }
          if (r && a < C[i]) {
            O[zb * l + o]++;
          }
          m[i * Pb + (j & Fb)] = f[i];
          h[i * Pb + (j & Fb)] = p[i];
          if (S[i] === j) {
            ee(i);
          }
          if (j - S[i] < R) {
            H(i, o, R);
          }
        }
      let [B, V] = [Math.ceil(c / 3), Math.ceil(v / 3)],
        W = Math.min(B, Math.round(341 / w / 3)),
        G = Math.min(V, Math.round(256 / w / 3)),
        K = s + 1,
        ne = (e, t) => {
          let n = 0;
          for (let r = 1; r <= V; r++) {
            let i = 0;
            for (let o = 1; o <= B; o++) {
              let u = r * K + o,
                d = (r - 1) * s + o - 1;
              if (((i += O[e * l + d]), (A[u] = i + A[u - K]), r >= G && o >= W)) {
                let i = u - G * K,
                  s =
                    (A[u] - A[u - W] - A[i] + A[i - W]) /
                    (Math.min(c, o * 3) - (o - W) * 3) /
                    (Math.min(v, r * 3) - (r - G) * 3);
                n = Math.max(n, s);
                if (t !== void 0 && s > Ib) {
                  te(d * 4 + ((e - 21) % 4), a, t);
                }
              }
            }
          }
          return n;
        };
      u.back = u.lag = u.backSix = u.beats = u.share = 0;
      u.past = r ? ne(zb) : 0;
      for (let e = 21; e < Rb; e++) u.share = Math.max(u.share, k[e] ? ne(e, !1) : 0);
      for (let e = 2; e < 21; e++) {
        let t = k[e] ? ne(e) : 0;
        if (t > u.back) {
          [u.back, u.lag] = [t, e / 2];
        }
        if (E && t > 0.21) {
          u.backSix = Math.max(u.backSix, ne(Bb + e));
        }
      }
      if ((u.back > 0.25 && (F = a + Mb), !r && a >= Math.max(F, I) && (D || u.share > Ib)))
        for (let e = 0; e < 4; e++) ne((D ? Rb : 21) + e, !0);
      return ((u.isQuick = a >= F && a < I), a < F || u.isQuick);
    },
    show: () => {
      M = j;
      N = g[j & Fb];
    },
  };
}
var [Xb, Zb] = [4, 2],
  [Qb, $b] = [1, 2],
  [ex, tx] = [0, 1],
  nx = 2.25,
  [rx, ix, ax] = [1, 4, 400],
  [ox, sx] = [0.45, 3],
  [cx, lx] = [3, 2],
  ux = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 1, 0],
  dx = [0, 0, 1, 2, 3, 4, 0, 0, 0, 2, 2, 3, 0, 0],
  fx = [0, 1, 1, 1, 1, 1, 0.1, 0.25, 1, 1, 1, 1, 0, 1],
  px = ux.length - 1,
  mx = [2, 6, 7],
  hx = Sn.cols * 4,
  gx = ["spare", "two spare", "three spare"];
function _x(e) {
  let t = Math.min(Math.floor(e), 254),
    n = Ob[t];
  return n + (Ob[t + 1] - n) * (e - t);
}
function vx(e, t) {
  let [n, r, i, a] = [0, 85, 0, 85].map((n, r) => {
      let i = (i) => _x(r < 2 ? n + i : (n + i) * t + e);
      return i(0) + i(170) - 2 * i(85);
    }),
    o = (a - i) / (r - n);
  return [o, ((i - o * n) * 63.75) / 14450];
}
var yx = new Int32Array(),
  bx = 0;
function xx({ cols: e }, t, n) {
  let r = e + 1,
    i = (e, i, a, o) => {
      let [s, c] = [e + i * r, n - i - o],
        [l, u] = [bx - s, bx - s - c * r],
        d = t - e - a;
      return yx[l] - yx[l - d] - yx[u] + yx[u - d];
    },
    a = i(0, 0, 0, 0),
    o = (t - 2 * lx) * (n - 2 * lx);
  return (
    o > 0 &&
    i(lx, lx, lx, lx) * t * n < a * o * 0.8 &&
    Math.max(i(cx, 0, 0, 0), i(0, cx, 0, 0), i(0, 0, cx, 0), i(0, 0, 0, cx)) < a - cx
  );
}
function Sx({ cols: e, rows: t }, n, r, i) {
  let a = e + 1,
    o = a * (t + 1);
  yx = yx.length < o ? new Int32Array(o) : yx.fill(0, 0, o);
  let s = 0;
  for (let o = 1, c = 0; o <= t; o++)
    for (let t = 1, l = 0; t <= e; t++, c++) {
      let e = o * a + t,
        u = e - r * a;
      if (((yx[e] = yx[e - a] + (l += i[c])), o >= r && t >= n)) {
        let t = yx[e] - yx[e - n] - yx[u] + yx[u - n];
        bx = t > s ? e : bx;
        s = Math.max(s, t);
      }
    }
  return s;
}
function Cx(e, t, n, { isOfPoints: r, isExact: i, isSmall: a }) {
  let o = e,
    s = o.cols,
    c = n.length,
    l = t * 4 * c,
    u = [0, 1, 2].map(() => new Float32Array(c * 12)),
    d = new Int32Array(c),
    [f, p] = [0, 1].map(() => new Uint8Array(c)),
    m = !1,
    h = new Float32Array(hx * Sn.rows),
    g = new Float32Array(Sn.cols * 3 + 4),
    _ = new Float64Array(Sn.cols),
    v = new Int32Array(t * c),
    y = 0,
    b = new Float32Array(l),
    [x, S] = [0, 1].map(() => new Uint8Array(l)),
    C = new Float32Array(l * +r),
    w,
    T = new Int32Array(),
    E,
    D = [],
    O = [],
    k = [],
    A = new Uint8Array(c),
    [j, M] = [new Float32Array(t), new Uint8Array(t)];
  function N(e) {
    if (!S[e]) {
      for (let t = 0; r && t < 4; t++) C[e + t * c] = b[e + t * c];
      S[e] = 1;
      v[y++] = e;
    }
  }
  function P(e, t) {
    N(e);
    b[e] = b[t];
    b[e + c] = b[t + c];
    b[e + c * 2] = b[t + c * 2];
    b[e + c * 3] = b[t + c * 3];
    x[e] = m ? x[t] : x[e];
    x[e + c] = x[t + c];
  }
  function F(e, t, n, r) {
    N(e);
    b[e] = 0.2126 * t + 0.7152 * n + 0.0722 * r;
    b[e + c] = Math.max(0, (t - n - r) * 320);
    let a = t + n + r,
      o = e < 4 * c ? 2e-4 : 0.01 * a + 6e-4,
      s = t > 0 && t + (i ? 0 : o) >= 0.795 * a;
    x[e + c] = s ? (t >= 0.805 * a ? 3 : 1) : 0;
    b[e + c * 2] = t;
    b[e + c * 3] = r;
  }
  let I,
    [L, R] = [[], 0];
  function z(e, [t, n, r], i) {
    let a = u[e],
      o = Math.min(t.length >> 2, c),
      s = (e, r) => (n === t ? 0 : ((r < 2 ? n : t)[e + 3] >> ((r % 2) * 8)) & 255),
      l = (e, i, o) =>
        Math.abs(t[e + o] * r - a[i + o]) > 0.25 ||
        (n !== t &&
          (Math.abs(n[e + o] * r - a[i + o + 3]) > 0.25 || Math.abs(s(e, o) - a[i + o + 9]) > 1)),
      [d, p] = [t, n].map(({ buffer: e }) => new Int32Array(e)),
      [m, h] = e || r !== R ? [] : L,
      g = (e) =>
        m !== void 0 &&
        (r === 1
          ? d[e] === m[e]
          : d[e * 2] === m[e * 2] &&
            d[e * 2 + 1] === m[e * 2 + 1] &&
            p[e * 2] === h[e * 2] &&
            p[e * 2 + 1] === h[e * 2 + 1]);
    [L, R] = e ? [L, R] : [[d, p], r];
    for (let e = 0, c = 0, u = 0; e < o; e++, c += 4, u += 12) {
      let o = i || (!g(e) && (l(c, u, 0) || l(c, u, 1) || l(c, u, 2)));
      for (let e = 0; o && e < 3; e++) {
        a[u + e] = t[c + e] * r;
        a[u + e + 3] = n[c + e] * r;
        a[u + e + 6] = n === t ? 0 : _x(a[u + e]) - _x(a[u + e + 3]);
        a[u + e + 9] = s(c, e);
      }
      f[e] = +o;
    }
  }
  function B(e) {
    let t = u[e],
      r = Math.min(Math.ceil(o.height) * s, c),
      i = 0;
    for (let t = 0; t < c; t++) {
      if (e > 0 ? f[n[t]] : f[t] && t < r && t % s < o.width) {
        d[i++] = t;
      }
    }
    for (let r = 0, a = -1; r < i; r++) {
      let i = (e > 0 ? n[d[r]] : d[r]) * 12,
        o = a < 0 ? 0 : i === a ? 12 : 3;
      for (; o > 0 && o < 12 && t[i + o] === t[a + o];) o++;
      p[r] = +(o === 12);
      a = i;
    }
    let a = (m = e === 0 && k.length > 1);
    D.forEach(([r, o, s, l], u) => {
      let f = ux[u] === e || E?.veils.length === 0,
        [m, h, g, _, v, y] = O[u],
        S = u * 4 * c;
      for (let u = 0; f && u < i; u++) {
        let i = d[u],
          f = (e > 0 ? n[i] : i) * 12,
          C = S + i;
        if (p[u]) {
          P(C, S + d[u - 1]);
          continue;
        }
        F(
          C,
          _x(t[f + 3] * l + r) + t[f + 6] * m + t[f + 9] * h,
          _x(t[f + 4] * l + o) + t[f + 7] * g + t[f + 10] * _,
          _x(t[f + 5] * l + s) + t[f + 8] * v + t[f + 11] * y,
        );
        if (a) {
          x[C] = +(b[C] < 0.834);
          A[i] |= (b[C + c] > 0 ? 1 : 2) | (x[C + c] ? 4 : 8) | (x[C] ? 16 : 32);
        }
      }
    });
    for (let e = 0, t = 0; a && e < i; e++) {
      t = p[e] ? t : A[d[e]];
      A[d[e]] = 0;
      ee(d[e], t & (t >> 1));
    }
  }
  function ee(e, t) {
    let n = k.length - 1;
    for (let r = 0, i = 0; t & 16 && r <= n; r++) {
      let t = k[r] + e,
        a = x[t];
      x[t] |= i | x[k[Math.min(r + 1, n)] + e];
      i = a;
    }
    for (let r = 0; t & 5 && r <= n; r++) {
      let t = k[r] + e,
        [n, i] = [b[t + c * 2], b[t + c * 3]],
        a = (b[t] - 0.2126 * n - 0.0722 * i) / 0.7152;
      j[r] = (n - a - i) * 320;
      M[r] = x[t + c] & 1;
    }
    for (let r = 0; t & 5 && r <= n; r++) {
      let t = k[r] + e + c,
        [i, a] = [Math.max(r - 1, 0), Math.min(r + 1, n)];
      b[t] = Math.max(j[r], -4 * Math.max(0, j[i], j[a]));
      x[t] ||= (M[i] | M[a]) * 3;
    }
  }
  function V(e, t, n, r) {
    h.set(e);
    for (let e = 0; e < 4; e++) {
      let [t, r] = e < 2 ? [4, Sn.cols] : [hx, Sn.rows],
        i = Math.max(0, ((n[e >> 1] * r) / 1.2) ** 2 * 0.5 - 1 / 24),
        a = Math.floor(Math.sqrt(3 * i + 0.25) - 0.5),
        o = ((a * 2 + 1) * (i - (a * (a + 1)) / 3)) / (2 * ((a + 1) ** 2 - i)),
        s = Math.min(a, r),
        c = s + 2;
      g.fill(0);
      for (let e = 0; e < r; e++) {
        let t = Math.min(e + s, r - 1),
          n = +(t < r - 1) + +(e > s);
        _[e] = t - Math.max(e - s - 1, -1) + n * o;
      }
      for (let n = 0; s + o > 0 && n < h.length / r; n += n % 4 == 2 ? 2 : 1) {
        let i = e < 2 ? (n >> 2) * hx + (n & 3) : n,
          a = 0;
        for (let e = 0; e < r; e++) g[e + c] = a += h[i + e * t];
        g.fill(g[r + c - 1], r + c, r + c * 2);
        for (let e = 0; e < r; e++) {
          let n = g[e + c + s],
            r = g[e + 1];
          h[i + e * t] = (n - r + (g[e + c + s + 1] - n + r - g[e]) * o) / _[e];
        }
      }
    }
    let i = u[t];
    for (let e = 0, t = 0, n = 0; t < h.length; e++, t += 4, n += 12) {
      let a = h[t] / 256,
        o = h[t + 1] / 256,
        s = h[t + 2] / 256,
        c =
          r ||
          Math.abs(a - i[n]) > 0.25 ||
          Math.abs(o - i[n + 1]) > 0.25 ||
          Math.abs(s - i[n + 2]) > 0.25;
      if (c) {
        i[n] = i[n + 3] = a;
        i[n + 1] = i[n + 4] = o;
        i[n + 2] = i[n + 5] = s;
      }
      f[e] = +c;
    }
    B(t);
  }
  function H(e, t, n) {
    let { veils: r } = e;
    o = t;
    T = new Int32Array();
    E = e;
    D = dx.slice(0, n / 4).map((t, n) => {
      let i = t === 2 || t === 3 ? e.ground : gn,
        [a, o] = [r[t] ?? i, fx[n]],
        s = 1 - (1 - (a[1020] - a[0]) / 255) * o;
      return [a[0] * o, a[1] * o, a[2] * o, s];
    });
    k = D.flatMap((e, t) => (i || ux[t] || t === px ? [] : [t]))
      .sort((e, t) => D[t][3] - D[e][3])
      .map((e) => e * 4 * c);
    O = D.map(([e, t, n, r], i) => [e, t, n].flatMap((e) => (i < px ? vx(e, r) : [0, 0])));
  }
  function U(e, t, n) {
    let o = t.veils.length > 0 && !r && !i ? 3 : 1;
    if (((w = e === "ground" ? void 0 : e[3]), e === "ground")) {
      I = void 0;
      let e = new Uint8Array(c * 4).map((e, n) => t.ground[n % 4]);
      for (let t = 0; t < o; t++) {
        z(t, [e, e, 1], n);
        B(t);
      }
      return;
    }
    let [s, ...l] = e.slice(0, 3).map(({ buffer: e }) => new Uint16Array(e));
    z(0, r || a ? [e[3], e[3], 1] : [l[0], l[1], 1 / 256], n);
    B(0);
    let u = I,
      d = (I = new Int32Array(s.buffer)),
      f = n || !u || d.some((e, t) => e !== u[t]);
    for (let e = t.blur > 0 ? 1 : 2; f && e < o; e++) {
      let r = Math.max(t.blur, e > 1 ? 56 : 0) * 1.2,
        i = [r / t.width, r / t.height];
      V(s, e, i, n);
    }
  }
  function te(...[e, t, n]) {
    let r = Math.ceil(o.height) * s,
      i = w?.length === r * 8,
      a = i ? new Int32Array(w.buffer, w.byteOffset, r * 2) : new Int32Array();
    for (let o = 0; i && o < Math.min(r, c); o++) {
      let i = (r + o) * 4,
        s = a[r + o] === T[r + o];
      for (let r = 0; !s && r < D.length; r++) {
        let [a, s] = [D[r], r * 4 * c + o],
          l = _x(w[i] * a[3] + a[0]),
          u = _x(w[i + 1] * a[3] + a[1]),
          d = _x(w[i + 2] * a[3] + a[2]);
        e[s] = 0.2126 * l + 0.7152 * u + 0.0722 * d;
        e[s + c] = Math.max(0, (l - u - d) * 320);
        e[s + c * 2] = l;
        e[s + c * 3] = d;
        for (let r = s; r < s + 4 * c; r += c) {
          t[r] = Math.min(t[r], e[r]);
          n[r] = Math.max(n[r], e[r]);
        }
      }
    }
    T = a;
  }
  function W() {
    for (let e = 0; e < y; e++) S[v[e]] = 0;
    y = 0;
  }
  return {
    next: b,
    isRed: x,
    shown: C,
    putAround: te,
    moved: v,
    movesNow: () => y,
    dress: H,
    paint: U,
    forgetMoves: W,
  };
}
function wx(
  { next: e, isRed: t, shown: n, putAround: r, moved: i, movesNow: a },
  o,
  s,
  { isOfPoints: c, isExact: l, isSmall: u },
  d,
) {
  let f = s * 4 * o,
    [p, m] = [0, 1].map(() => new Float32Array(f)),
    [h, g] = [0, 1].map(() => new Uint8Array(f)),
    _ = new Float32Array(f * +c),
    [v, y] = [0, 1].map(() => new Uint8Array(f * +c)),
    [b, x, S] = [0, 1, 2].map(() => new Float32Array(f * +(c && !l))),
    C = new Int8Array(f),
    w = !l && !c,
    [T, E] = [0, 1].map(() => new Float32Array(f * +w)),
    D = new Int32Array(f * +w),
    O = Array.from({ length: 7 }, (e, t) => new Int32Array(f).fill(d.at(t - 7) ?? 0)),
    [k, A, j, M, N, P, F] = O,
    I = O[u ? 2 : 4],
    L = O[O.indexOf(I) + 1],
    R = new Int32Array(f),
    z = 0,
    B = new Uint32Array(f),
    ee = I.slice(0, 4 * o),
    V = new Int32Array(o + 1),
    H = new Uint8Array(o * +c),
    [U, te] = [0, 1].map(() => new Int32Array(H.length)),
    W = 0,
    [G, K, ne] = [!1, !0, !1],
    [re, ie, ae] = [0, 0, 0],
    [oe, q] = [A[0], M[0]],
    J,
    Y = new Int32Array(s * 4).fill(2 ** 31 - 1),
    [se, ce] = [0, 1].map(() => k.slice(0, 4 * o * !c));
  function le(e) {
    return e < (J.isFlat ? 2 : 1) * 4 * o;
  }
  function ue(e) {
    return c && !le(e) ? 2 : 4;
  }
  function de(t, n, r = 1) {
    let i = n === tx ? Math.sqrt(Math.abs(e[t + o])) : 0,
      a = n === ex ? Math.max(e[t], p[t], m[t]) : 1,
      s = Math.min(0.03, 0.044 * Math.sqrt(a)),
      c = t < 4 * o ? 0.02 + (s + 0.075 * i) * r : 0.08 + 0.14 * i + (0.03 + 0.06 * i) * r;
    return l ? 0 : c;
  }
  function fe(n, r, i, a) {
    let o = Math.abs(e[n] - i);
    if (r === ex) {
      let r = Math.min(e[n], i),
        s = a < 1 && (h[n] | t[n]) > 0;
      return o >= 0.1 * a && (s || r < 0.8 / a ** 0.5);
    }
    return r === tx ? o > 20 * a && (h[n] | t[n]) > +(a > 1) : o >= 0.2 * a;
  }
  function pe(t, n) {
    let r = e[t],
      i = C[t] === 0 && Math.abs(r - m[t]) > Math.abs(r - p[t]) ? m[t] : p[t],
      a = r > i ? 1 : -1;
    return a !== C[t] && fe(t, n, i, 1 - de(t, n)) ? a : 0;
  }
  function me(t, r) {
    if (ie - ae > (r > tx ? 40 : 170)) return v[t];
    let i = r === tx ? 13 : 0.04,
      a = t - r * o,
      s = e[t] - p[t],
      c = s > 0 ? S[t] - b[t] : x[t] - S[t],
      l =
        Math.abs(p[a] - m[a]) < 0.1 * sx &&
        (r <= tx || Math.abs(p[t] - m[t]) < 0.2 * sx) &&
        c > Math.abs(s) * ox,
      u = Math.abs(p[t] - _[t]) < i && Math.abs(n[t] - p[t]) < i && Math.abs(e[t] - m[t]) < i;
    return ((y[t] = u ? Math.min(y[t] + 1, 9) : 0), l || u ? Math.min(v[t] + 1, 9) : 0);
  }
  function he(e, t) {
    let n = e - (t >> 2) * se.length;
    if (k[e] > ce[n]) {
      se[n] = Math.max(se[n], k[e]);
      ce[n] = mx.includes(t >> 2) ? ce[n] : k[e];
    }
  }
  function ge(e) {
    let t = (e / o) | 0;
    Y[t] = Math.max(Y[t], (k[e] = A[e]));
    he(e, t);
    oe = Math.max(oe, (A[e] = j[e]));
    j[e] = M[e];
    q = Math.max(q, (M[e] = N[e]));
    N[e] = P[e];
    P[e] = F[e];
  }
  function _e(e, t, n) {
    if (c) {
      V[le(e) ? e % o : o] = n;
      v[e] = G ? v[e] : me(e, t);
      _[e] = m[e];
      b[e] = x[e] = S[e];
      if (!l && !G && e >= 4 * o) {
        be(e, n);
      }
    } else {
      let t = e % ee.length;
      ee[t] = Math.max(ee[t], L[e]);
    }
  }
  function ve(e, t) {
    ge(e);
    B[e] <<= 8;
    F[e] = t;
  }
  function ye() {
    for (let e = 0; e < z; e++) ve(R[e], re);
    z = 0;
  }
  function be(e, t) {
    let [n, r] = [e % o, Math.floor(e / o / 4)],
      i = r < 3 || r > 4;
    for (let t = 0; i && !H[n] && t < 4; t++) {
      let r = t * o + n,
        [a, s, c] = [p[r], m[r], _[r]];
      i =
        F[r] < F[e] - 3 ||
        Math.max(Math.abs(a - s), Math.abs(c - s)) < [0.11, 22, 0.22, 0.22][t] ||
        (t === ex && Math.min(a, s) > 0.79);
    }
    if (i && (!H[n] || L[e] > te[n] + 6)) {
      H[n] = r;
    }
    if (H[n] === r) {
      te[n] = Math.max(te[n], L[e]);
      if (t - F[e] <= 10) {
        U[n] = t;
        W++;
      }
    }
  }
  function xe(n, r, i) {
    let a = e[n] - T[n];
    return r === tx ? Math.abs(a) > 20 * i && (a < 0 || t[n] > +(i > 1)) : fe(n, r, T[n], i);
  }
  function Se(e, t) {
    return xe(e, t, 1 + de(e, t, 0)) ? 0 : $b;
  }
  function Ce(t, n, r) {
    let i = r - D[t];
    if ((e[t] - p[t]) * C[t] > 0) {
      if (i > Zb) {
        E[t] = D[t] > 0 ? p[t] : E[t];
        D[t] = r;
      }
    } else {
      if (i > Xb) {
        E[t] = p[t];
        D[t] = 0;
      } else {
        E[t] = (e[t] - E[t]) * C[t] > 0 ? e[t] : E[t];
        D[t] = 0;
        g[t] |= r - F[t] <= Xb ? Se(t, n) : 0;
      }
    }
  }
  function we(t, n) {
    let r = e[t],
      i = (r > m[t]) - +(r < p[t]),
      a = Math.sign(D[t]),
      o = n - D[t] * a;
    if (a !== i || o > Zb) {
      let e = a === i || o > Xb;
      E[t] = a < 1 ? E[t] : e ? m[t] : Math.max(E[t], r);
      T[t] = a > -1 ? T[t] : e ? p[t] : Math.min(T[t], r);
      D[t] = i * n;
    }
  }
  function Te(n, r, i) {
    let a = G || K,
      o = e[n],
      s = a ? 0 : pe(n, r),
      c = G || s !== 0,
      l = (g[n] & Qb) > 0,
      u = (g[n] & $b) > 0,
      d = c || (l && C[n] !== 0);
    if (c) {
      _e(n, r, i);
      ge(n);
    }
    let f =
      (l && (C[n] === 0 || r === tx || fe(n, r, m[n], 1 - de(n, r)))) ||
      (u && i - F[n] > Zb && xe(n, r, 1 - de(n, r)));
    return (
      (c || f) &&
        ((B[n] = c ? B[n] << 8 : B[n] + Math.min(i - F[n], 255 - (B[n] & 255))),
        (F[n] = i),
        (ne = !0)),
      a
        ? ((p[n] = m[n] = o),
          (h[n] = t[n]),
          (C[n] = 0),
          (g[n] = +G),
          w && ((T[n] = E[n] = o), (D[n] = 0)))
        : s !== 0 || (o - p[n]) * C[n] > 0
          ? (s !== 0 && w && ((T[n] = E[n] = C[n] || s < 0 ? E[n] : T[n]), (D[n] = i)),
            s * p[n] < s * m[n] && (m[n] = p[n]),
            (g[n] =
              +((s !== 0 || l) && !fe(n, r, m[n], 1 + de(n, r, 0))) |
              (w && (s !== 0 || u) ? Se(n, r) : 0)),
            (p[n] = o),
            (h[n] = t[n] | (s === 0 && C[n] > 0 ? h[n] : 0)),
            (C[n] = s || C[n]))
          : ((h[n] |= t[n]),
            C[n] === 0 && ((p[n] = Math.min(p[n], o)), (m[n] = Math.max(m[n], o)))),
      d
    );
  }
  function Ee(e) {
    for (let t of O) {
      let n = new Int32Array(o),
        r = new Int32Array(256),
        i = 0;
      t.forEach((e, t) => {
        n[t % o] = Math.max(n[t % o], e);
      });
      n.forEach((e) => r[Math.min(re - e, 255)]++);
      for (let t = r[0]; t <= e; t += r[i]) i++;
      t.forEach((e, n) => {
        t[n] = l ? 0 : Math.max(e, i < 255 ? re - i : 0);
      });
    }
    ee.fill(re);
    K ||= l;
  }
  function De(e) {
    [p, m, T, E, D, h, g, C, B, ...O].forEach((t) => t.copyWithin(e * o, 0, o * 4));
  }
  function Oe(e, t) {
    J = e;
    Y.fill(Math.max(re, ...d));
    [se, ce].forEach((e) => e.fill(0));
    for (let e = 0; !c && e < t * o; e++) he(e, (e / o) | 0);
  }
  function ke(n, s, l, u, d) {
    let f = ux.indexOf(1) * 4 * o,
      [_, v] = [0, 0],
      y = a();
    [ie, G, ne] = [s, u, !1];
    ye();
    if (S.length > 0) {
      r(S, b, x);
    }
    for (let e = 0; G && e < l * o; e++) _ += +Te(e, Math.floor(e / o) % 4, n);
    for (let r = 0; !G && r < 4; r++) {
      let a = K ? -1 : [0.087, 13.4, 0.17, 0.17][r],
        s = K ? 1 / 0 : [0.12, 1 / 0, 0.24, 0.24][r],
        l = c && r > tx;
      for (let u = 0; u < y; u++) {
        let d = i[u] + r * o;
        if (l && ue(i[u]) <= r) continue;
        let y = e[d],
          b = (y - p[d]) * C[d];
        if (w && C[d] === 0) {
          we(d, n);
        } else {
          if (w && (b > 0 || D[d] > 0)) {
            Ce(d, r, n);
          }
        }
        if (C[d] === 0 && y - p[d] < a && m[d] - y < a && (!g[d] || (y === p[d] && y === m[d]))) {
          p[d] = Math.min(p[d], y);
          m[d] = Math.max(m[d], y);
          h[d] |= t[d];
        } else {
          if (C[d] && !g[d] && !K && -b < a) {
            p[d] = b > 0 ? y : p[d];
            h[d] = t[d] | (b > 0 && C[d] < 0 ? 0 : h[d]);
          } else {
            if ((w ? (E[d] - y) * C[d] : -b) >= s && (r > ex || Math.min(y, p[d]) < 0.75)) {
              _e(d, r, n);
              if (c && d < 4 * o) {
                ve(d, n);
              } else {
                R[z++] = d;
              }
              if (w) {
                T[d] = E[d];
                D[d] = n;
              }
              m[d] = (p[d] - m[d]) * C[d] > 0 ? p[d] : m[d];
              p[d] = y;
              h[d] = t[d];
              g[d] = 0;
              C[d] = -C[d];
              _++;
              v += +(d >= f);
            } else {
              if (Te(d, r, n)) {
                _++;
                v += +(d >= f);
              }
            }
          }
        }
      }
    }
    return ((re = n), (ae = ie), (K = d), (W *= 0.9), [_, v, ne, W]);
  }
  return {
    swungIn: O,
    third: I,
    again: B,
    halfway: ee,
    lastIn: Y,
    anyIn: se,
    sureIn: ce,
    bareIn: V,
    blinks: v,
    jumps: y,
    lens: H,
    lensIn: U,
    latestNow: () => re,
    fullestNow: () => oe,
    fullerNow: () => q,
    kindsAt: ue,
    swingAt: pe,
    settle: ye,
    resize: Ee,
    addView: De,
    regather: Oe,
    countSwings: ke,
  };
}
function Tx({ grids: e }, t, n) {
  let { isOfPoints: r, isExact: i, isSmall: a } = t,
    o = r ? 2 : +!a,
    s = e[o],
    { cols: c, rows: l } = s,
    u = c * l,
    d = r ? fx.indexOf(0.1) : a ? 2 : ux.length,
    f = Int32Array.from({ length: u }, (e, t) => {
      let n = (e, t, n) => Math.min(Math.floor(((e + 0.5) * n) / t), n - 1);
      return n(Math.floor(t / c), s.height, Sn.rows) * Sn.cols + n(t % c, s.width, Sn.cols);
    }),
    p = Cx(s, d, f, t),
    { moved: m, movesNow: h, dress: g, paint: _, forgetMoves: v } = p,
    {
      swungIn: y,
      third: b,
      again: x,
      halfway: S,
      lastIn: C,
      anyIn: w,
      sureIn: T,
      bareIn: E,
      blinks: D,
      jumps: O,
      lens: k,
      lensIn: A,
      latestNow: j,
      fullestNow: M,
      fullerNow: N,
      kindsAt: P,
      swingAt: F,
      settle: I,
      resize: L,
      addView: R,
      regather: z,
      countSwings: B,
    } = wx(p, u, d, t, n),
    [ee, V] = y,
    [H, U, te, W, G] = [0, 0, 0, 0, 4],
    [K, ne] = [!1, !0],
    re = !1,
    ie = 0,
    [ae, oe] = [0, !1],
    q = !1,
    J = -1,
    Y,
    se = new Uint8Array(C.length),
    ce = new Uint8Array(C.length),
    [le, ue] = [-1, []],
    de = [],
    fe = new WeakMap(),
    pe = new Int32Array(d * 4 * u);
  function me({ width: e, height: t }, n = 1) {
    q = n < Math.min(1, 341 / e, 256 / t);
    te = Math.round(Math.min(n, 341 / e) * s.width);
    W = Math.round(Math.min(n, 256 / t) * s.height);
    let r = te * W;
    U = Math.max(r / 40, Math.sqrt(r) * 0.93);
    H = r / 4 - Math.min(r / 8, U) * +!i;
  }
  function he(e) {
    let { width: t, height: n, veils: r } = e,
      a = H;
    s = e.grids[o];
    me(e);
    if (Y && (Y.width !== t || Y.height !== n)) {
      L(Math.min(a, H) / 2);
      J = j();
    }
    let c = Math.max(t / Sn.cols, n / Sn.rows),
      l =
        (!i && e.blur > 0 && (e.blur < Math.max(c * 1.25, 7) || e.blur > 24)
          ? d
          : Math.min(d, px)) * 4;
    for (
      G = r.length > 0 ? Math.min(G, l) : G, re ||= !!Y && !i && !Y.veils.length != !r.length;
      r.length > 0 && G < l;
      G += 4
    ) {
      re ||= Y !== void 0 && !i;
      R(G);
    }
    Y = e;
    g(e, s, G);
    z(e, G);
  }
  function ge(e, t, n, r, a = !1) {
    I();
    le = -1;
    [ie, oe] = [r, a];
    let o = Y !== t || ne;
    ne = e === null;
    if (Y !== t) {
      he(t);
    }
    K = re || (!i && (n || e === null));
    if (e !== null) {
      _(e, t, o);
    }
  }
  function _e(t, n, a = !1, c = t <= 0) {
    let [l, d] = [1, 0];
    for (let e = 1; e < u; e++) {
      l += n[e];
      d += n[e - 1] & ~n[e];
    }
    let [f, p] = [(U * d * 1.3) / l, (te * W) / (s.width * s.height)],
      m = c && l * p + U * Math.sqrt(p) <= (te * W) / 4,
      h = Math.min((te * W - U) / 4, l * p + f),
      g = Math.max(U, f * (2 - Math.sqrt(p))),
      _ = t + (a || (i && !r) ? (te * W) / 4 + (a ? g : q ? 0 : f) : Math.max(H, m ? h - t : 0));
    return (l > _ && !fe.has(n) && fe.set(n, Sx(e[o], te, W, n)), l > _ && fe.get(n) > _);
  }
  function ve(e, t = !1) {
    let n = (te * W) / 4,
      r = (t ? nx : 1.5) * Math.sqrt(n),
      i = Math.max(t ? -H : 0, n - r - H);
    return _e(i, e) && _e(Math.min(0, i), e);
  }
  function ye(t, n) {
    let r = e[o],
      [i, a] = [Math.min(te + 1, r.cols), Math.min(W + 1, r.rows)];
    return (fe.set(t, Sx(r, i, a, t)), ve(t) || (n && ve(t, !0) && xx(r, i, a)));
  }
  function be(e, t) {
    let n = new Uint8Array(u),
      i = 0;
    for (let a = e; a < G; a += r ? G : 4)
      for (let e = 0, r = a * u; se[a] && e < u; e++, r++) {
        if (pe[r] >= t && !n[e]) {
          i += n[e] = 1;
        }
      }
    return [n, i];
  }
  function xe(e, t, n = !1) {
    let a = t === "soon" && !r,
      o = gx.indexOf(t) + 1;
    if (((!a || J >= e || n) && I(), M() < e && !o && !a)) return !0;
    if (a) {
      let t = new Uint8Array(u),
        r = 0;
      for (let n = 0; n < S.length; n++) {
        if (S[n] >= e && !t[n % u]) {
          r += t[n % u] = 1;
        }
      }
      if (r <= H || !_e(0, t)) return !0;
      if (J < e && !n)
        return !(
          ve(t) ||
          [0, 1, 2, 3].some((n) =>
            _e(
              0,
              t.map((t, r) => +(S[n * u + r] >= e)),
            ),
          )
        );
    }
    if (!K && o && o < 3 && N() < e) return !0;
    let s = j() + 1,
      c = n && le === e && t === void 0;
    le = n || t ? -1 : e;
    if (!c) {
      [ue, de] = [[], []];
      ce.fill(0);
    }
    let l = K || (t !== void 0 && !o),
      d = y[1 + o],
      p = h();
    for (let t = 0; !c && !l && t < p; t++)
      for (let n = 0, r = P(m[t]); n < r; n++) {
        let r = m[t] + n * u,
          i = o === 2 ? (x[r] >>> 24) - 4 : 0;
        if (d[r] - Math.max(0, i) >= e && F(r, n) !== 0) {
          ue.push(r);
          ce[(r / u) | 0] = 1;
        }
      }
    if (ue.length === 0 && !l) return !0;
    let g = !r || oe === !0;
    if (l && !g && !K) return !0;
    let _ = a ? b : l ? (K ? d : V) : ee,
      v = _ === ee && !r;
    if (v) {
      pe.set(n ? T : w);
      se.fill(0).fill(1, 0, 4);
      ue.forEach((e) => {
        let t = (e / w.length) | 0;
        if (!n || !mx.includes(t)) {
          pe[e - t * w.length] = s;
        }
      });
    }
    (c || v ? [] : se).forEach((t, n) => {
      se[n] = +(_ !== ee || ce[n] > 0 || C[n] >= e);
      if (se[n]) {
        pe.set(_.subarray(n * u, (n + 1) * u), n * u);
      }
    });
    (v ? [] : ue).forEach((e) => (pe[e] = s));
    for (let e of n ? mx : []) {
      se.fill(0, e * 4, (e + 1) * 4);
      de = de.map((e, t) => (r && se[t] ? e : void 0));
    }
    let E = r ? G : 4,
      k = new Set();
    ce.forEach((e, t) => e && k.add(t % E));
    let A = (t) => (de[t] ??= be(t, e)),
      L = Array.from({ length: E }, (e, t) => t).filter((e) => (l || k.has(e)) && A(e)[1] > H),
      R = (e, t) =>
        L.some((r) => {
          let [i] = A(r);
          return _e(e, t ? i.map((e, n) => +(e > 0 && t(r * u + n))) : i, n);
        }),
      z = !R(0),
      B = g && z && !n,
      U = (te * W) / 4,
      ne = !i && !r && U >= 50,
      re = ne ? Math.min(H, U - nx * Math.sqrt(U)) : H;
    for (let e = 0; B && e < E; e += 4) {
      let t = [0, 1, 2, 3].map((t) => e + t);
      if (l || t.some((e) => k.has(e))) {
        let e = t.map(A),
          [[n], [r], [i], [a]] = e;
        if (
          e.reduce((e, [, t]) => e + t, 0) > re &&
          ye(
            n.map((e, t) => e | r[t] | i[t] | a[t]),
            ne,
          )
        )
          return !1;
      }
    }
    let ie = Math.min(H / 2, rx * Math.sqrt(U)),
      ae = r && !i && U < ax;
    for (let e = 0; ae && e < E; e += 4) {
      let t = [0, 1, 2, 3].map((t) => e + t),
        n = l || t.some((e) => k.has(e)) ? t.map(A) : [];
      if (n.reduce((e, [, t]) => e + t, 0) > H - ie) {
        let [t, r] = [0, 1].map(() => new Uint8Array(u));
        if (
          (n.forEach(([n], i) =>
            n.forEach((n, a) => {
              let o = (e + i) * u + a;
              t[a] |= n & +(D[o] >= ix);
              r[a] |= n & +((i === tx ? D : O)[o] >= ix);
            }),
          ),
          _e(-ie, r, !1, !1) || _e(-ie / (U < 25 ? 2 : 1), t, !1, !1))
        )
          return !1;
      }
    }
    if (g || z) return z;
    let q = oe;
    return !(
      R(U, (e) => pe[e] === s) ||
      R(U - H, (e) => D[e] > 1) ||
      (typeof q == "function" && R(0, (e) => q(f[e % u])))
    );
  }
  function Se(e) {
    le = -1;
    let [t, n, a, o] = B(e, ie, G, K, ne);
    v();
    K = re = ne && !i;
    ae = ae * 0.9 + t;
    let s =
        r &&
        !i &&
        ae > H &&
        e % 3 == 0 &&
        _e(
          0,
          k.map((t, n) => +(E[n] > Math.max(0, e - 12))),
        ),
      c =
        o > H / 4 &&
        e % 3 == 0 &&
        _e(
          0,
          k.map((t, n) => +(Math.max(E[n], A[n]) > e - 12)),
        );
    return [t / H || a / 1e9, n / H, s, c ? k : void 0];
  }
  function Ce(e) {
    me(Y, 1 / 3);
    let t = !xe(e, "soon");
    return (
      me(Y),
      Array.from(t ? S.keys() : [])
        .filter((t) => S[t] >= e)
        .map((e) => e % u)
    );
  }
  return { weigh: ge, allows: xe, soonIn: Ce, commit: Se };
}
var Ex = 1e3,
  [Dx, Ox] = [150, 60],
  [kx, Ax] = [0.1, 100],
  [jx, Mx, Nx] = [333, 9, 6],
  [Px, Fx] = [400, 300],
  [Ix, Lx] = [655, 670];
function Rx(e, t, n) {
  return [!1, !0].map((r) => Tx(e, { isOfPoints: r, isExact: t }, n));
}
function zx() {
  let e = [],
    t,
    n = "";
  return (r, i, a, o, s) => {
    let { width: c, height: l, cols: u, rows: d } = i.grids[2],
      f = n === (n = `${i.width} ${i.height}`),
      p = new Uint8ClampedArray(u * d * 4 * o),
      m = 0;
    e.splice(0, f ? e.length - 15 : 1 / 0);
    e.push([r[3], a]);
    t = o && f ? t : void 0;
    for (let [n, r] of e.splice(0, o ? 3 : 0)) {
      p.set(n.subarray(0, p.length));
      for (let e = 0; s && e < p.length; e += 4) {
        let t = i.veils[s[e >> 2] - 1];
        for (let n = 0; t && n < 3; n++) p[e + n] = t[p[e + n] * 4 + n];
      }
      t ??= Yb(0, u, d, !0, -1, 1333);
      t.count(p, r, Math.floor(c), Math.floor(l), i.width / c);
      t.show();
      let { back: e, backSix: a } = t.last;
      m = Math.max(m, a > 1 / 4 ? 6 : e > 1 / 4 || (!s && a > 0.21) ? 5 : 0);
    }
    return m;
  };
}
function Bx(e) {
  let t = [],
    [n, r, i] = [1];
  return (a, o, s) => {
    let c = { isOfPoints: !1, isExact: !0, isSmall: !0 },
      l = o.isFlat ? o.veils : [];
    for (
      i = i?.grids === o.grids ? i : { ...o, veils: l }, r = a && (r ?? Tx(i, c, []));
      t[0] <= s - 657;
      n++
    )
      t.shift();
    r?.weigh([a, a, a, a], i, !1, s);
    r?.commit(n + t.length);
    t.push(s);
    let u = r?.allows(n, "soon") === !1;
    return (r && !u && e?.(r.soonIn(n), s), u);
  };
}
function Vx(e, t) {
  let n = [],
    r,
    [i, a] = [[], []],
    [o, s, c, l] = [1, -1 / 0, 0, ""];
  return (u, d, f, p) => {
    for (r ??= Rx(d, !0, []), p !== l && ([l, s, i, a] = [p, -1 / 0, [], []]); n[0] <= f - 960; o++)
      n.shift();
    let m = f - s > 999 ? null : u,
      h = o + n.push(s) - 1,
      g = Math.floor(f / jx);
    r.forEach((e) => e.weigh(m, d, !1, f, t(Mx / 3)));
    let _ = n.findLastIndex((e) => e <= f - 930) + 1;
    return (
      [o, o + _].forEach((e, t) => {
        let n = (t) => !r.every((n) => n.allows(e, void 0, t));
        if (a.at(-1 - t) !== g && n(!1)) {
          a = [...a.slice(-1), g];
        }
        if (i.at(-1 - t) !== g && n(!0)) {
          c = i.at(-1) > g - Mx ? c : g;
          i = [...i.slice(1 - Nx), g];
        }
      }),
      a.at(-2) > g - Mx / 3 && e(),
      r.forEach((e) => e.commit(h)),
      (s = f),
      i.at(-Nx) > g - Mx && g - c >= Nx - 1
    );
  };
}
function Hx(e) {
  let t = [],
    [n, r] = [-1 / 0, 1 / 0],
    i = (e) => t.findLastIndex((t) => t <= e),
    a = (n, r) => e(t.length - 1 - i(n), r);
  return {
    counts: () => {
      t.push(n);
      t.splice(0, i(n - 990 - Dx));
    },
    weighs: () => a(n - 990) || a(n - 657, "two spare") || (r < 1 / 0 && !a(r, "spare")),
    holds: (e, t) => {
      let n = e - 990 - Dx * +t;
      r = a(n, "spare") ? n : 1 / 0;
    },
    shows: (e, i) => {
      t[t.length - 1] -= i ? 1 / 0 : 0;
      [n, r] = [e, 1 / 0];
    },
  };
}
function Ux(e) {
  let t = e.ownerDocument.createElement("canvas").getContext("2d", { willReadFrequently: !0 });
  return (
    t && ((t.fillStyle = J(e).getComputedStyle(e).outlineColor), t.fillRect(0, 0, 256, 1)),
    t?.getImageData(0, 0, 256, 1).data
  );
}
function Wx(e) {
  return e.hasAttribute("data-engine-backdrop") && !e.firstElementChild?.style.opacity;
}
function Gx(e, t) {
  e.requestAnimationFrame(() => e.requestAnimationFrame(t));
}
function Kx() {
  let [e, t, n] = [-1 / 0, -1 / 0, -1 / 0],
    [r, i] = [0, !1];
  return {
    move: () => void (i = !0),
    flip: (e) => void (n = e),
    back: (n, a) => {
      [e, t] = [Math.max(t, a), n];
      r = i && n - e < Px ? n + Fx : r;
      i = !1;
    },
    isPassing: (e) => e < r,
    isPaging: (r, i, a) => r - Math.max(a ? e : -1 / 0, Math.min(n, i ? r : t)) < 999,
  };
}
function qx(e, t, n) {
  let r = t - Math.min(2, t % 64),
    i = t + Math.min(3, 64 - (t % 64));
  for (let t = -128; t <= 128; t += 64) e.fill(n, Math.max(0, r + t), Math.max(0, i + t));
}
function Jx(e) {
  let t = e,
    n = J(t),
    r = t.ownerDocument.createElement("div"),
    i = () => void (F = n.performance.now()),
    a = new Float64Array(2560).fill(-1 / 0),
    o = -1 / 0,
    s = (e, t) => e.forEach((e) => qx(a, e, (o = t))),
    [c, l] = [zx(), Bx(s)],
    u = Bx(),
    [d, f] = [zx(), -1 / 0],
    p,
    [m, h, g] = [-1 / 0, -1 / 0, -1 / 0],
    _ = () => E - o < jx * Mx,
    v = (e) => E - a[e] < jx * Mx,
    y = (e = Mx) => E - h < jx * e,
    b = () => y() || E - g < jx * Mx,
    x = () => E - m < 999 || b() || _(),
    S = Vx(i, y),
    C = [],
    w = [],
    T = [],
    [E, D] = [0, 1 / 0],
    O = [],
    k = [],
    A = "ground",
    j,
    [M, N] = [],
    [P, F, I] = [0, -1 / 0, -1 / 0],
    [L, R] = [-1 / 0, 0],
    z = Kx(),
    B = !1,
    ee = 0,
    [V, H, U, te, W] = [1, 0, 0, 0, 0],
    [G, K] = [0, 0],
    [ne, re, ie] = [-1 / 0, 1 / 0, -1 / 0],
    [ae, oe] = [-1 / 0, -1 / 0],
    [q, Y] = [!1, ""],
    se = Hx((e, t) => T.some((n) => !n.allows(V + C.length - e, t))),
    [ce, le, ue, de] = [0, 0, 0, -1 / 0],
    fe = [],
    pe = [0],
    me = 0,
    [he, ge, _e] = [!1, !1, !1],
    [ve, ye, be] = [!1, !1, !1],
    [xe, Se, Ce] = [!1, !1, !1],
    we = 0,
    [Te, Ee] = [1 / 0, 1e3 / 60],
    De;
  function Oe(e, t) {
    for (let n of C.slice(0, Math.max(0, e - V + 1)))
      n[0] = Math.min(n[0], Math.max(t, n[1], n[2] ?? 0));
  }
  function ke() {
    return Math.min(Number(t.ownerDocument.timeline?.currentTime), n.performance.now());
  }
  function Ae(e) {
    let { element: t, identifier: n, presentationTime: i } = e,
      [a, o, s] = String(n).split(" ").map(Number),
      c = C[a - V];
    if (t?.parentNode === r && i && c) {
      Te = Math.min(Te, i - o - 4);
      let e = c[0] < i ? ee + 1 : a;
      C.slice(Math.max(0, e - V), a - V + 1).forEach((e) => (e[0] = 1 / 0));
      ee = a;
      c[1] = Math.min(c[1], s);
      Oe(a, i);
    }
  }
  function je(e) {
    let i = Math.max(0, H + 1 - V),
      a = (e) => Math.max(...C.slice(i).map((t) => t[e]));
    const first = a(0);
    const last = a(1);
    for (let index = i; index < C.length; index++) C[index] = [first, last];
    H = V + C.length - 1;
    [te, ie] = [0, n.performance.now()];
    if (De && !he) return;
    let o = t.ownerDocument.createElement("div"),
      s = e ? ie : 1 / 0;
    o.setAttribute("elementtiming", `${H} ${ke()} ${s}`);
    o.style.position = "absolute";
    o.textContent = ".";
    r.append(o);
    if (r.childElementCount > 8) {
      r.firstChild?.remove();
    }
    if (!De && t.isConnected && n.PerformanceObserver) {
      r.style.cssText =
        "position:absolute;inset:50%;width:4px;height:4px;z-index:-1;font-size:2px;line-height:1;color:var(--cds-surface-1);contain:strict";
      t.append(r);
      De = new n.PerformanceObserver((e) => {
        e.getEntries().forEach(Ae);
      });
      De.observe({ type: "element" });
    }
  }
  function Me(e, t, i = K, a = -1 / 0) {
    if (t === 0) Oe(e, n.performance.now());
    else {
      let o = K;
      r.style.translate = `${(G += +(i === o)) % 8}px`;
      n.requestAnimationFrame((n) => {
        Ee = Math.min(Ee, n - a);
        Me(e, t - 1, o, n);
      });
    }
  }
  function Ne() {
    return k.some(([, e]) => e === "back" || e === "covered");
  }
  function Pe(e, t, r, i = j) {
    let a = Math.max(
        n.performance.now(),
        Te < 1 / 0 && k.length === 0 && Array.isArray(e) ? ke() + Math.min(Te, Ee) - 0.9 : 0,
      ),
      o =
        999 +
        (((q || a - oe < 400) && Te < 1 / 0 && !k.some(([, e]) => e === "ground")) || a - re > Dx
          ? Ox
          : 0);
    for (; C[0]?.[0] <= a - o; V++) {
      C.shift();
      w.shift();
    }
    for (let n of e === void 0 ? [] : T) {
      let r = b() || Ne();
      n.weigh(e, i, t, E, r || (_() && v));
    }
    return (T.length > 0 || !(O.at(-6) >= V)) && T.every((e) => e.allows(V, r));
  }
  function Fe(e, t = e) {
    let r = n.performance.now() + (t ? 150 : 0),
      i = V + C.length,
      a = T.map((e) => e.commit(i)),
      o = a.reduce((e, [t]) => e + t, 0);
    return (
      C.push([e || o > 0 ? 1 / 0 : -1 / 0, r]),
      w.push(E),
      se.counts(),
      (O = e ? [...O.slice(-6), i] : O),
      (me = t ? i + 1 : me),
      (m = a[1]?.[2] ? E : m),
      (f = a[1]?.[3] ? E : f),
      (p = a[1]?.[3] ?? p),
      (te += o + +e),
      (W += (a[0]?.[1] ?? 0) + +e),
      a[0]?.[0] ?? 0
    );
  }
  function Ie() {
    return n.performance.now() - ne < jx * Mx;
  }
  function Le() {
    let [e, t] = [n.performance.now(), Re()],
      r = C.findIndex(([, t]) => t > e - Ix),
      [i, a] = [Lx, Ix].map((e) => w.findIndex((t) => t > E - e)),
      o = Math.min(Math.max(r, i), a),
      s = Math.max(me, V + o),
      c = o >= 0 && T[0]?.allows(s, "two spare") === !1;
    return ((F = c ? e : F), c && !t);
  }
  function Re() {
    return we > 0 || n.performance.now() - F < 1998;
  }
  function ze() {
    if (we > 0) {
      we = 0;
      F = Math.max(F, n.performance.now() - 999);
    }
  }
  function Be() {
    return !t.parentElement?.querySelector("[data-engine-still-ground]");
  }
  function Ve() {
    let e = Wx(t);
    return ((A = e && !_e && A === "ground" ? null : A), e);
  }
  function He() {
    let e = V + C.length;
    n.setTimeout(() => {
      if (
        e === V + C.length &&
        !Array.isArray(A) &&
        C.every(([e]) => e < n.performance.now() - 999)
      ) {
        [T, S] = [[], Vx(i, y)];
        [c, l] = [zx(), Bx(s)];
        u = Bx();
        [d, p] = [zx(), void 0];
        a.fill(-1 / 0);
        m = h = g = o = -1 / 0;
        j = N = void 0;
      }
    }, jx * Mx);
  }
  function Ue() {
    let e = (...e) => A !== null && k.every(([, t]) => e.includes(t)),
      r = n.performance.now(),
      i = t.hasAttribute("data-engine-backdrop"),
      a = Ve();
    if (
      be ||
      r - I < 300 ||
      r - L < 200 ||
      (e("back") && !a && r - P < Ex) ||
      (_e && k.some(([, e]) => !e) && r - P < 50)
    )
      return !1;
    if (I > 0 && A !== "ground") {
      Ke();
    }
    let o = e("look") && (Re() ? Pe(null, !0, "spare") : Pe(void 0, !1, "everywhere"));
    if (((I = o ? r : -1 / 0), e("look"))) return (Gx(n, () => (R = r)), o);
    N ??= j && { ...j, veils: [] };
    let s = A === "ground" && e("theme", "look"),
      c = e("ground") || (!i && e("ground", "back")),
      l = (s || c) && Be() ? "ground" : null,
      u = (l && N) || j,
      d = s || !l,
      f = !(Ce && a) && (s || Ne() || Re());
    return !Pe(l, d, l || f ? "spare" : void 0, u) ||
      (f && O.at(-5) >= V) ||
      !Pe(void 0, !1, "everywhere")
      ? !1
      : ((F = Ne() && !l ? r : F),
        c && l && ze(),
        Fe(d, !0),
        je(!1),
        Me((U = H), 3),
        (pe = s ? [H, j ? void 0 : Ux(t)] : [0]),
        ([A, j] = [l, u]),
        k.some(([, e]) => e === "covered") && Ke(),
        He(),
        !0);
  }
  function We() {
    if (k.length > 0 && Ue()) {
      k.splice(0).forEach(([e]) => e());
    } else {
      if (k.length > 0 && !xe) {
        xe = !0;
        n.requestAnimationFrame(() => {
          xe = !1;
          We();
        });
      }
    }
  }
  function Ge() {
    if (be) {
      be = !1;
      Ke();
    }
  }
  function Ke(e) {
    if (((fe = fe.filter((e) => n.performance.now() - e < Dx * 2)), e === "look" && fe.shift())) {
      let e = C[pe[0] - V];
      if (e?.[0] > 0) {
        [e[0], e[1]] = [1 / 0, n.performance.now() + 50];
        Me(pe[0], 3);
      }
      return;
    }
    if (
      (Ge(),
      Ve(),
      (ge ||= e !== "look" || n.performance.now() - de > 999),
      (_e ||= e === "ground"),
      (F = n.performance.now()),
      e === "look" && z.flip(F),
      e !== "look" || !Array.isArray(A))
    ) {
      let n = (A || e === "ground") && I < 0 && Be(),
        r = !A || !n || e !== "ground";
      A = n && e ? "ground" : null;
      j &&= { ...j, ground: (A && Ux(t)) ?? j.ground };
      Pe(A, r);
      we = e ? we : V + C.length;
      Ce = r && e === "ground";
      queueMicrotask(() => queueMicrotask(() => (Ce = !1)));
      Fe(r, !0);
      je(!1);
      Me((U = H), 3);
    }
  }
  function qe(e) {
    let t = j?.veils !== e.veils;
    A = A === "ground" && !Be() ? null : A;
    let [n, r] = pe,
      i = !j && A && C[n - V] && O.at(-1) === n && !(O.at(-2) >= V) && r;
    if (((O = i ? [] : O), (T = j ? T : Rx(e, !1, O)), !j && A && (i || e.veils.length > 0))) {
      let t = { ...e, veils: e.veils.map(() => gn) },
        r = (e) => T.map((t) => (t.weigh(A, e, !1, 0), t.commit(n))).some(([e]) => e > 0);
      if (i) {
        r({ ...t, ground: i });
        fe = i.some((t, n) => t !== e.ground[n % 4]) ? fe : [];
      }
      if (!r(t) && i) {
        C[n - V] = [-1 / 0, 0];
      }
    }
    j = e;
    if (t && A !== null) {
      Pe(A, !1);
      Fe(!1, !0);
    }
  }
  let Je = {
    admitsUnread: (e) => (
      j && (qe(e), (I = -1 / 0)),
      (be =
        A === "ground" &&
        Be() &&
        !_e &&
        !Re() &&
        k.length === 0 &&
        Pe(void 0, !1, "everywhere") &&
        !(O.at(-5) >= V)),
      (ae = be ? n.performance.now() : ae),
      be
    ),
    expects: (e) => {
      if (!j) {
        qe(e);
      }
    },
    isOver: (e, t, n, r, i = r) => {
      [q, Y] = [q && Y === i, i];
      let a = ge || _e ? "" : r;
      return ((ge = !1), Ie() && S(e, t, n, a));
    },
    admits: (e, t, r, i = n.performance.now(), a = i, o = n.performance.now()) => {
      let s = E,
        m = Math.min(i, D);
      [E, D] = [i, 1 / 0];
      let _ = Math.max(m - 60, s - 4),
        v = o - (m < i ? m : a),
        y = n.performance.now() + Ee;
      for (let e of v > 60 ? C : []) {
        if (e[0] > 0 && e[1] >= _) {
          e[0] = Math.max(e[0], (e[2] = y));
        }
      }
      g = l(e[5], t, i) ? i : g;
      g = u(e[6], t, i) ? i : g;
      let S = i - f < 999 || b(),
        O = Math.max(c(e, t, i, x()), d(e, t, i, !!p && S, p));
      g = O > 0 ? i : g;
      h = O > 5 ? i : h;
      let [j, N] = [K, I > 0];
      qe(t);
      I = -1 / 0;
      let P =
          A === null || (r && A !== "ground" && (M?.width !== t.width || M.height !== t.height)),
        L = k.some(([, e]) => e === "back");
      F = L ? n.performance.now() : F;
      let R = k.filter(([, e]) => e === "covered" || e === "back").length,
        ee = ce - (ce = n.performance.now());
      le *= Math.exp(Math.min(0, ee) / 999);
      let W = le < 2 && ce - ue < Ex,
        G = L || (Re() && !P),
        J = !(L || P || N),
        Y = z.isPaging(ce, L, J) ? "three spare" : G ? "spare" : void 0,
        de = !B && z.isPassing(ce),
        fe =
          !_e &&
          !de &&
          (be || R === k.length || (R === 0 && W)) &&
          ((Pe(e, P, Y) && (!we || we >= V || Pe(void 0, !1, "spare")) && (r || P || !Le())) || be);
      if (
        ((q ||= Array.isArray(A) && !P && !_e && (!fe || Re() || re < 1 / 0) && se.weighs()),
        (Se = fe && !be && (P || A === "ground")),
        (r ||= be),
        (be = !1),
        fe)
      ) {
        let a = !Array.isArray(A) && !(C[0]?.[0] > 0),
          o = Fe(P, r || P || L);
        se.shows(i, a);
        le += Array.isArray(A) && !P && !L ? o / (1 + t.veils.length * 2) : 0;
        ae = Array.isArray(A) ? ae : n.performance.now();
        [A, M] = [e, r ? t : M];
        k.splice(0, R).forEach(([e]) => e());
        ze();
      } else if (!_e && !de) {
        ne = n.performance.now();
        let e = w.findIndex((e) => e > i - 999);
        oe = e >= 0 && T.some((t) => !t.allows(V + e)) ? ne : oe;
        se.holds(i, !(ne - re > Dx));
        me = V + C.length + 1;
      }
      return (
        (re = fe ? 1 / 0 : Math.min(re, ne)),
        (ve ||= fe),
        (K += +fe),
        queueMicrotask(() => {
          let e = n.performance.now() - ie >= Ax,
            t = C.findLastIndex((e) => e[1] <= i),
            r = Math.min(H, V + t);
          if (U < r) {
            Me((U = r), 3, j);
          }
          if ((e ? te > 0 : he && te > kx) && !ye) {
            he = Ie() || n.performance.now() - ae < 999 || !Pe(void 0, !1, "soon");
            je(!0);
          }
          ye = !1;
        }),
        fe
      );
    },
    skips: (e) => (D = Math.min(D, e)),
    wantsSmall: x,
    wantsCopy: (e, t = !0, n = !1) => {
      if (n && t && ve && !Se) {
        if (!Array.isArray(A) || k.length > 0 || !Pe(A, !0, Re() ? "spare" : void 0)) return !1;
        Fe(!0);
      }
      let r = ve && (e || W >= 1);
      return ((ye = ve &&= !(r && t)), (W *= +!(r && t)), r);
    },
    isClose: () => he,
    leave: (e, r) => {
      if (r !== "theme") {
        Ge();
      }
      let i = r === "theme" && (be || Array.isArray(A)) ? "look" : r;
      if (i === "covered" && (A === "ground" || !t.hasAttribute("data-engine-backdrop")))
        return (Array.isArray(A) && Ke(), e(), () => void 0);
      _e &&= i !== "back";
      P = n.performance.now();
      L = i === "covered" ? P : L;
      if (i === "back") {
        z.back(P, ae);
      }
      N = j && { ...j, veils: [] };
      Oe(1 / 0, n.performance.now() + Ex);
      let a = () => {
        if (r === "theme" && (I < 0 || Array.isArray(A))) {
          de = Math.max(ie, I);
          fe = [...new Set(fe).add(de)];
        }
        e();
      };
      return (
        k.push([a, i]) === 1 && ((ue = P), queueMicrotask(We)),
        () => {
          let e = k.findIndex(([e]) => e === a);
          k.splice(e, +(e >= 0));
          _e ||= e >= 0 && i === "back" && !k.some(([, e]) => e === "back");
        }
      );
    },
    charge: Ke,
    admitsKept: (e, t) => {
      if (I > 0 && I === R && Array.isArray(A)) {
        I = -1 / 0;
        Ke();
      }
      let n = k.splice(0),
        r = n.filter(([, e]) => e === "back" || e === "covered");
      k.push(...r);
      let i = j;
      j = Array.isArray(A) ? t : j;
      B = !0;
      let a = Je.admits(e, t, !0);
      return ((B = !1), (j = a ? j : (i ?? j)), k.push(...n.filter((e) => !r.includes(e))), a);
    },
    close: () => {
      De?.disconnect();
      De = void 0;
      He();
    },
    moveTo: (e) => {
      if (e !== t) {
        z.move();
        De?.disconnect();
        De = void 0;
      }
      t = e;
      n = J(t);
      xe = !1;
    },
  };
  return Je;
}
var Yx = new WeakMap(),
  Xx = new WeakMap(),
  Zx = new WeakMap(),
  Qx = new WeakSet();
function $x(e, t) {
  return Yx.get(e) ?? Jx(t);
}
function eS(e) {
  let t = [...(Zx.get(e) ?? [])],
    n = t.some(([e]) => e(!0));
  t.forEach(([, e]) => e(n));
}
function nS(e, t, n) {
  let r = !1,
    i;
  function a() {
    return (
      t.clientWidth * t.clientHeight === 0 ||
      t.style.visibility === "hidden" ||
      J(t).getComputedStyle(e).visibility === "hidden"
    );
  }
  function o() {
    n.charge(Xx.get(e) === t ? "ground" : void 0);
  }
  function s(e) {
    if (!(!t.isConnected || !a())) {
      if (t.style.opacity === "") {
        t.style.opacity = "0";
        if (!e) {
          o();
        }
      } else {
        if (r) {
          r = !1;
          i?.();
        }
      }
    }
  }
  function c(o) {
    let c = t.isConnected && t.style.opacity !== "" && !r && (!o || wn.has(t)) && !a(),
      l = c && o && wn.get(t)(Qx.delete(e));
    if (!(o ? l : c)) return !1;
    p.forEach(([, e, t]) => t() && e(!1));
    let u = Xx.get(e);
    return (
      (r = !0),
      Xx.set(e, t),
      n.moveTo(t),
      (i = n.leave(() => {
        r = !1;
        t.style.opacity = "";
        s(!1);
      }, "back")),
      l && !n.admitsKept?.(...l) && ((r = !1), i(), Xx.set(e, u)),
      t.style.opacity === ""
    );
  }
  function l() {
    eS(e);
    p.forEach(([e]) => e(!1));
  }
  function u({ propertyName: e, target: r }) {
    if (r !== t) return;
    let i = t.getAnimations().filter((e) => e.transitionProperty === "visibility");
    i.forEach((e) => e.cancel());
    if (e === "outline-color" || i.length > 0) {
      n.charge("look");
    }
    l();
  }
  t.style.opacity = Yx.has(e) ? "0" : "";
  t.style.outlineColor = "var(--cds-surface-1)";
  t.style.transition = "visibility 1ms, outline-color 1ms";
  t.style.transitionTimingFunction = "linear(0.1, 0.9), ease";
  Xx.set(e, Xx.get(e) ?? t);
  Yx.set(e, n);
  n.moveTo(t);
  let d = new (V(t))(l),
    f = [
      c,
      s,
      () => r,
      () => {
        if (t.style.opacity !== "" && !r) {
          d.disconnect();
          d.observe(t);
        }
      },
      () => t.style.opacity !== "" && !a() && !!wn.get(t)?.(!0),
    ],
    p = (Zx.get(e) ?? new Set()).add(f);
  return (
    Zx.set(e, p),
    d.observe(t),
    t.addEventListener("transitionend", u),
    () => {
      p.delete(f);
      d.disconnect();
      i?.();
      t.removeEventListener("transitionend", u);
      if (t.style.opacity === "") {
        o();
      }
      n.close();
    }
  );
}
export { $x as holdOf, nS as attachHold };
