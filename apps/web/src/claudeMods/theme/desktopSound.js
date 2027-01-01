// Ported from Claude Desktop 7.37095.0 (pretty/ce9e6e377-sound.js): the `sound` parser, the synth
// render queue and the player (24 kHz AudioContext, cues, ambience, volume). Re-port, never
// hand-edit. Changes: shimmed imports, a plain `epitaxy-theme-sound` store for zustand, and no
// voice mode (`Bt` is false).
const m = () => {};
const E = () => {};
const C = () => {};
const _ = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function T(initial) {
  let value = initial;
  const listeners = new Set();
  return {
    read: () => value,
    set: (next) => {
      if (next === value) return;
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
function b(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new DOMException(`${label} timed out`, "TimeoutError")),
      ms,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
var ye = ["send", "tool", "compact", "done", "ask", "error", "click"],
  be = ["sine", "triangle", "square", "saw", "bell"],
  xe = ["white", "pink", "brown", "crackle"],
  Se = ["lowpass", "highpass", "bandpass"],
  Ce = 1500,
  we = /^([A-G])([#b]?)(\d)$/,
  Te = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 },
  F = {
    step: [0, 2, 0],
    attack: [0.002, 2, 0.005],
    release: [0.01, 4, 0.4],
    gain: [0, 1, 0.5],
    pan: [-1, 1, 0],
    glide: [-24, 24, 0],
    scatter: [0.02, 10, 0],
    reverb: [0, 1, 0],
  },
  Ee = ["wave", "notes", "step", "attack", "release", "gain", "pan", "glide", "filter", "tremolo"],
  De = ["step", "attack", "release", "glide"],
  Oe = ["notes", "step", "glide"],
  I = class extends Error {};
function ke(e) {
  try {
    if (!je(e))
      throw new I(`sound may hold at most ${Ce} values, counting every field and list entry`);
    let t = R(e, "sound", ["ambience", "cues"]),
      n = t.cues === void 0 ? {} : R(t.cues, "sound.cues", ye),
      r = {};
    for (let e of ye) {
      if (n[e] !== void 0) {
        r[e] = Ie(n[e], `sound.cues.${e}`, e);
      }
    }
    if (t.ambience === void 0 && Object.keys(r).length === 0)
      throw new I("sound needs an ambience or at least one cue");
    return {
      ambience: t.ambience === void 0 ? null : Ie(t.ambience, "sound.ambience", "ambience"),
      cues: r,
    };
  } catch (e) {
    if (e instanceof I) return e.message;
    throw e;
  }
}
function L(e) {
  return (e.notes.length - 1) * e.step + e.attack + e.release;
}
function Ae(e) {
  return Math.max(...e.layers.map((e) => e.notes.length));
}
function je(e) {
  let t = [e];
  for (let e of t)
    if (typeof e == "object" && e) {
      let n = Array.isArray(e) ? e.length : Object.keys(e).length;
      if (t.length + n > Ce) return !1;
      t.push(...Object.values(e));
    }
  return !0;
}
function R(e, t, n) {
  if (typeof e != "object" || !e || Array.isArray(e))
    throw new I(`${t} is an object with any of ${n.join(", ")}`);
  let r = Object.keys(e).find((e) => !n.includes(e));
  if (r !== void 0)
    throw new I(
      `${t} takes no "${r.slice(0, 32).replace(/[^ -~]/g, "?")}": it takes ${n.join(", ")}`,
    );
  return Object.fromEntries(Object.entries(e));
}
function z(e, t, n) {
  let [r, i, a] = n;
  if (e === void 0 && !Number.isNaN(a)) return a;
  if (typeof e != "number" || !(e >= r && e <= i)) throw new I(`${t} is a number, ${r} to ${i}`);
  return e;
}
function Me(e, t, n) {
  let r = n.find((t) => t === e);
  if (r === void 0) throw new I(`${t} is one of ${n.join(", ")}`);
  return r;
}
function Ne(e, t, n) {
  if (!Array.isArray(e) || e.length < 1 || e.length > n) throw new I(`${t} is a list of 1 to ${n}`);
  return Array.from(e);
}
function Pe(e, t) {
  let [, n, r, i] = (typeof e == "string" ? we.exec(e) : null) ?? [],
    a = (Te[n ?? ""] ?? NaN) + Number(r === "#") - Number(r === "b") + (Number(i) - 4) * 12,
    o = typeof e == "number" ? e : 440 * 2 ** (a / 12);
  if (o !== 0 && !(o >= 20 && o <= 1e4))
    throw new I(
      `${t} is a note name such as "C5" or "F#3", a pitch of 20 to 10000 hertz, or 0 for a rest`,
    );
  return o;
}
function Fe(e, t, n) {
  let r = n === "ambience",
    i = R(e, t, r ? [...Ee, "drone", "scatter"] : Ee),
    a = Me(i.wave, `${t}.wave`, [...be, ...xe]),
    o = xe.includes(a),
    s = i.drone === !0;
  if (r && (s ? i.scatter !== void 0 : i.scatter === void 0))
    throw new I(`${t} needs exactly one of drone: true and scatter`);
  if (i.drone !== void 0 && !s) throw new I(`${t}.drone is true, or left out`);
  let c = [
    [s, "a drone sounds without a break", De],
    [o, "a noise has no pitch", Oe],
    [n === "click", "a click plays one note, chosen by where it lands", ["step"]],
  ];
  for (let [e, n, r] of c) {
    let a = r.find((t) => e && i[t] !== void 0);
    if (a !== void 0) throw new I(`${t} takes no ${a}: ${n}`);
  }
  let l = o ? [1] : Ne(i.notes, `${t}.notes`, 16).map((e, n) => Pe(e, `${t}.notes[${n}]`)),
    u = i.filter === void 0 ? null : R(i.filter, `${t}.filter`, ["type", "hz", "to"]),
    d = i.tremolo === void 0 ? null : R(i.tremolo, `${t}.tremolo`, ["hz", "depth"]),
    f = u === null ? 0 : z(u.hz, `${t}.filter.hz`, [20, 1e4, NaN]),
    p = {
      wave: a,
      notes: l,
      step: z(i.step, `${t}.step`, F.step),
      attack: z(i.attack, `${t}.attack`, F.attack),
      release: z(i.release, `${t}.release`, F.release),
      gain: z(i.gain, `${t}.gain`, F.gain),
      pan: z(i.pan, `${t}.pan`, F.pan),
      glide: z(i.glide, `${t}.glide`, F.glide),
      filter: u && {
        type: Me(u.type, `${t}.filter.type`, Se),
        hz: f,
        to: z(u.to, `${t}.filter.to`, [20, 1e4, f]),
      },
      tremolo: d && {
        hz: z(d.hz, `${t}.tremolo.hz`, [0.05, 30, NaN]),
        depth: z(d.depth, `${t}.tremolo.depth`, [0, 1, NaN]),
      },
      scatter: z(i.scatter, `${t}.scatter`, F.scatter),
    };
  if (!s && L(p) > 4)
    throw new I(
      `${t} lasts ${L(p).toFixed(1)} seconds, and the most is 4: shorten its notes, step or release`,
    );
  return p;
}
function Ie(e, t, n) {
  let r = R(e, t, ["layers", "reverb"]),
    i = {
      layers: Ne(r.layers, `${t}.layers`, 8).map((e, r) => Fe(e, `${t}.layers[${r}]`, n)),
      reverb: z(r.reverb, `${t}.reverb`, F.reverb),
    },
    a = i.reverb * 3,
    o = n === "click" ? Ae(i) : 1,
    s = n === "ambience" ? 256 : 32,
    c = 0,
    l = 0;
  for (let e of i.layers) {
    let t = e.attack + e.release,
      r = a === 0 ? 0 : L(e) + a;
    if (n === "click") {
      c += o * t;
    } else {
      if (n === "ambience") {
        if (e.scatter === 0) {
          c += e.notes.length * 16;
        } else {
          c += e.notes.length * t + (e.step === 0 ? e.notes.length : 1) * r;
          l += e.scatter * (L(e) + a);
        }
      } else {
        c += e.notes.length * t;
      }
    }
  }
  if ((a > 0 && (c += n === "ambience" ? 16 : o * (Math.max(...i.layers.map(L)) + a)), c > s))
    throw new I(
      `${t} would take ${Math.ceil(c)} seconds of audio to render, and the most is ${s}. Use fewer or shorter notes, or less reverb`,
    );
  if (l > 24)
    throw new I(
      `${t} scatters about ${Math.ceil(l)} hits at once, and the most is 24: lower a scatter, a release or the reverb`,
    );
  return i;
}
var ze = 96 * 2 ** 20,
  B = new Map(),
  V = T(!1),
  H = Ue(),
  Be = null,
  U = !1,
  Ve,
  He = m;
function Ue() {
  let e = () => ({
    asks: new Map(),
    asked: [],
    isStarted: !1,
    failures: 0,
    dueAt: 0,
  });
  return { now: e(), cues: e(), ambience: e() };
}
function We(e) {
  return e.kind + JSON.stringify(e.patch);
}
function Ge(e) {
  let t = B.get(e);
  return (t !== void 0 && (B.delete(e), B.set(e, t)), t?.sound);
}
function Ke(e, t) {
  let n = 0,
    r = (e) => {
      let t = new AudioBuffer({
        length: e[0].length,
        numberOfChannels: e.length,
        sampleRate: 24e3,
      });
      return (e.forEach((e, n) => t.copyToChannel(e, n)), (n += e[0].byteLength * e.length), t);
    },
    i = {
      takes: t.takes.map(r),
      loop: t.loop && r(t.loop),
      scatters: t.scatters.map((e) => ({ ...e, takes: e.takes.map(r) })),
    };
  B.set(e, { sound: i, bytes: n });
  let a = 0;
  for (let [e, t] of [...B].reverse()) {
    a += t.bytes;
    if (a > ze) {
      B.delete(e);
    }
  }
}
async function qe(e) {
  Be ??= Promise.resolve(
    new Worker(new URL("./synth.worker.js", import.meta.url), { type: "module", name: "sound" }),
  );
  let t = await Be;
  return new Promise((n, r) => {
    t.onmessage = (e) => n(e.data);
    t.onerror = r;
    t.onmessageerror = r;
    t.postMessage(e, []);
  });
}
function Je() {
  Be?.then((e) => e.terminate(), m);
  Be = null;
}
function Ye(e) {
  return e.failures >= 3;
}
async function Xe(t, n, r) {
  let i = H,
    a = Date.now(),
    o = !1,
    s = !1;
  U = !0;
  try {
    let e = await b(qe(r), 2e4, "render");
    if (i === H) {
      Ke(n, e);
      t.asks.delete(n);
      o = !0;
    }
  } catch (e) {
    s = e instanceof DOMException && e.name === "TimeoutError";
  }
  if (i !== H) return;
  U = !1;
  t.failures = o ? 0 : t.failures + 1;
  let c = o ? (Date.now() - a) * 2 : 5e3;
  t.dueAt = Math.max(t.dueAt, Date.now() + c);
  if (!o) {
    Je();
    t.isStarted = !1;
  }
  if (Ye(t)) {
    E(
      "theme_sound_render_failed",
      e(
        Error("a theme's sound could not be rendered"),
        "a theme's sound could not be rendered",
        "literal",
      ),
      {
        recovered: !1,
        attemptCount: 3,
        extra: { last_timed_out: s, has_any_render: B.size > 0 },
      },
    );
  }
  He();
  Ze();
}
function Ze() {
  clearTimeout(Ve);
  let e = 1 / 0;
  for (let t of Object.values(H)) {
    let n = V.read() || Ye(t) ? void 0 : [...t.asks].find(([e]) => !B.has(e));
    if (((t.isStarted &&= n !== void 0), !(U || n === void 0))) {
      if (!t.isStarted && Date.now() < t.dueAt) {
        e = Math.min(e, t.dueAt);
        continue;
      }
      if (!t.isStarted && t !== H.now) {
        t.dueAt = Date.now() + 2e3;
      }
      t.isStarted = !0;
      Xe(t, ...n);
    }
  }
  if (!U && e < 1 / 0) {
    Ve = setTimeout(Ze, e - Date.now());
  }
}
function Qe(e, t) {
  let n = H[e],
    r = new Map(t.map((e) => [We(e), e])),
    i = [...r.keys()],
    a = i.join() === n.asked.join();
  r.forEach((e, t) => Ge(t));
  n.isStarted &&= a;
  n.failures = a ? n.failures : n.failures % 3;
  n.asks = r;
  n.asked = i;
  Ze();
}
function $e(e) {
  He = e;
}
function et(e) {
  let t = [H.cues, H.ambience],
    n = t.some(({ asked: e }) => e.some((e) => B.has(e))),
    r = V.read();
  V.set(!e && (r || (!n && t.some(Ye))));
  if (r && e) {
    Ze();
  }
}
function tt() {
  if (V.read()) {
    V.set(!1);
    Object.values(H).forEach((e) => {
      e.failures = 0;
      e.dueAt = 0;
    });
    Ze();
  }
}
function nt() {
  return V.read();
}
function rt(e) {
  return V.subscribe(e);
}
function it() {
  clearTimeout(Ve);
  Je();
  B.clear();
  H = Ue();
  U = !1;
  V.set(!1);
}
var W = { cue: 0.015, volume: 0.03, out: 0.08, across: 0.45 },
  at = 1e3,
  ot = {
    send: 700,
    click: 700,
    tool: 700,
    done: at,
    ask: at,
    error: at,
    compact: at,
  },
  st = 10 ** ((0.6 * -6 * (1 - 1 / 20)) / 20),
  G = [],
  K = T(!1),
  q = null,
  ct = 1,
  lt = null,
  J = null,
  ut = null,
  dt = 0,
  ft = -1 / 0,
  pt = 0,
  mt = !1,
  ht,
  gt;
function _t(e, t) {
  return { kind: e === "click" ? "click" : "cue", patch: t };
}
function vt() {
  clearTimeout(ht);
  ht = setTimeout(() => {
    if (G.length === 0 && J === null) {
      mt = !0;
      q?.context.suspend().catch(m);
    }
  }, 3e4);
}
function yt(e) {
  let t = q?.context;
  Mt();
  Tt(e);
  clearTimeout(ht);
  q = null;
  if (t !== void 0) {
    setTimeout(() => t.close().catch(m), e * 7 * 1e3);
  }
}
function bt() {
  if (q !== null) return q;
  try {
    let e = new AudioContext({ sampleRate: 24e3, latencyHint: 0.05 }),
      t = new DynamicsCompressorNode(e, {
        threshold: -6,
        ratio: 20,
        knee: 0,
        attack: 0.003,
        release: 0.15,
      }),
      n = new GainNode(e, { gain: ct * st }),
      r = () => {
        if (q?.context === e) {
          yt(0);
          pt += 1;
          if (pt <= 3) {
            setTimeout(Y, 2e3);
          }
        }
      };
    t.connect(n).connect(e.destination);
    e.addEventListener("error", r);
    e.addEventListener("statechange", () => {
      if (e.state === "closed") {
        r();
      } else {
        if (q?.context === e) {
          pt = e.state === "running" ? 0 : pt;
          K.set(K.read() && e.state !== "running");
          Y();
        }
      }
    });
    q = { context: e, input: t, volume: n };
  } catch {}
  return q;
}
async function xt() {
  let e = bt();
  return (
    vt(),
    e !== null &&
      (mt || e.context.state !== "running") &&
      ((mt = !1), await b(e.context.resume(), at, "resume").catch(m)),
    e === null || e !== q ? null : (K.set(e.context.state !== "running"), K.read() ? null : e)
  );
}
function St({ context: e, input: t }, n) {
  let r = new GainNode(e, { gain: n });
  return (r.connect(t), { fader: r, sources: new Set() });
}
function Ct({ fader: e, sources: t }, n, r, i, a) {
  let { context: o } = e,
    s = Math.max(-0.7, Math.min(0.7, r)),
    c = i / Math.sqrt(1 + Math.sin((Math.abs(s) * Math.PI) / 2)),
    l = new AudioBufferSourceNode(o, n),
    u = l.connect(new StereoPannerNode(o, { pan: s })).connect(new GainNode(o, { gain: c }));
  return (
    u.connect(e),
    t.add(l),
    (l.onended = () => {
      u.disconnect();
      t.delete(l);
      a?.();
    }),
    l
  );
}
function wt({ fader: e, sources: t }, n) {
  let { currentTime: r, state: i } = e.context;
  e.gain.setTargetAtTime(0, r, n);
  t.forEach((e) => e.stop(r + n * 7));
  setTimeout(() => e.disconnect(), i === "running" ? n * 8 * 1e3 : 0);
}
function Tt(e) {
  if (J !== null) {
    clearInterval(J.planId);
    wt(J, e);
    J = null;
    et(!1);
    vt();
  }
}
function Et() {
  let e = J;
  e?.sound.scatters.forEach((t, n) => {
    let { currentTime: r } = e.fader.context,
      i = () => (0.25 - 0.75 * Math.log(1 - Math.random())) / t.perSecond,
      a = e.nextHits[n] ?? -1;
    for (a = a < r ? r + i() * Math.random() : a; a < r + 3; a += i()) {
      let n = Math.floor(Math.random() * t.takes.length),
        r = (Math.random() * 2 - 1) * t.cents,
        i = t.pan + (Math.random() * 2 - 1) * 0.6,
        o = { buffer: t.takes[n], detune: r };
      Ct(e, o, i, 1 - Math.random() / 2).start(a);
    }
    e.nextHits[n] = a;
  });
}
function Y() {
  let e = ct > 0 ? lt : null;
  if (e === null) {
    Tt(W.out);
    return;
  }
  let t = J?.key === e ? J.sound : Ge(e);
  if (t !== void 0) {
    if ((clearTimeout(gt), mt || q?.context.state !== "running")) Pt();
    else if (J?.key !== e) {
      Tt(W.across);
      let { currentTime: n } = q.context,
        r = setInterval(Et, 1e3);
      J = { ...St(q, 0), key: e, sound: t, nextHits: [], planId: r };
      J.fader.gain.setTargetAtTime(1, n, W.across);
      Et();
      et(!0);
      if (t.loop !== null) {
        Ct(J, { buffer: t.loop, loop: !0 }, 0, 1).start(n, Math.random() * 16);
      }
    }
  }
}
async function Dt(e, t, n) {
  let r = Date.now(),
    i = dt,
    a = await xt(),
    o = Date.now() - r > ot[t];
  if (a === null || o || i !== dt || nt()) return;
  let s = Math.max(0, Math.min(0.999, n)),
    c = e.takes[Math.floor(s * e.takes.length)],
    l = t === "click" ? (s * 2 - 1) * 0.7 : 0,
    u = St(a, 1);
  G.push(u);
  G.splice(0, Math.max(0, G.length - 4)).forEach((e) => wt(e, W.cue));
  Ct(u, { buffer: c }, l, 1, () => {
    u.fader.disconnect();
    G.splice(0, G.length, ...G.filter((e) => e !== u));
    vt();
  }).start(0.1);
}
$e(() => {
  ut?.();
  Y();
  et(J !== null);
});
function Ot(e) {
  ct = Math.max(0, Math.min(1, e || 0)) ** 2;
  q?.volume.gain.setTargetAtTime(ct * st, q.context.currentTime, W.volume);
  Y();
}
function kt(e) {
  Qe(
    "cues",
    ye.flatMap((t) => {
      let n = e.cues[t];
      return n === void 0 ? [] : [_t(t, n)];
    }),
  );
}
function X(e, t, n = 0.5) {
  let r = e.cues[t],
    i = t === "tool" || t === "compact",
    a = i && Date.now() - ft < 250;
  if (r === void 0 || ct === 0 || a) return !1;
  ft = i ? Date.now() : ft;
  let o = _t(t, r),
    s = We(o),
    c = Ge(s);
  if ((t === "send" && jt(), c !== void 0)) return (Dt(c, t, n), !0);
  if (t === "click") return (kt(e), !1);
  let l = t === "done" || t === "error",
    u = Date.now() + (l ? 5e3 : 700);
  return (
    (ut = () => {
      let e = Ge(s);
      if (e !== void 0 && Date.now() <= u) {
        Dt(e, t, n);
      }
      if (e !== void 0 || Date.now() > u) {
        ut = null;
      }
    }),
    Qe("now", [o]),
    !0
  );
}
function At(e) {
  let t = e && { kind: "ambience", patch: e },
    n = t && We(t);
  if (n !== lt) {
    clearTimeout(gt);
    gt = setTimeout(Tt, 5e3, W.across);
  }
  lt = n;
  Qe("ambience", t === null || J?.key === n ? [] : [t]);
  Y();
}
function jt() {
  ut = null;
}
function Mt() {
  dt += 1;
  jt();
  G.splice(0).forEach((e) => wt(e, W.cue));
}
function Nt() {
  lt = null;
  clearTimeout(gt);
  yt(W.out);
  it();
  K.set(!1);
}
function Pt() {
  xt().then((e) => e && Y());
}
function Ft() {
  return K.read();
}
function It(e) {
  return K.subscribe(e);
}
C(Nt);
// Desktop's `epitaxy-theme-sound` store: off until the person turns a theme's sound on.
const SOUND_SETTINGS_KEY = "epitaxy-theme-sound";
function readSoundSettings() {
  try {
    const e = JSON.parse(localStorage.getItem(SOUND_SETTINGS_KEY) ?? "null");
    return typeof e == "object" && e !== null
      ? {
          isOn: e.isOn === !0,
          playsAmbience: e.playsAmbience !== !1,
          volume: e.volume === "low" || e.volume === "high" ? e.volume : "medium",
        }
      : { isOn: !1, playsAmbience: !0, volume: "medium" };
  } catch {
    return { isOn: !1, playsAmbience: !0, volume: "medium" };
  }
}
var Z = (() => {
  const store = T(readSoundSettings());
  return {
    getState: store.read,
    setState: (patch) => {
      const next = { ...store.read(), ...patch };
      try {
        localStorage.setItem(SOUND_SETTINGS_KEY, JSON.stringify(next));
      } catch {}
      const before = store.read();
      store.set(next);
      if (before.isOn && !next.isOn) {
        Nt();
      }
    },
    subscribe: store.subscribe,
  };
})();
var Lt = 1e3,
  Rt = new Map(),
  zt = -1 / 0;
function Bt() {
  return !1;
}
function Ht() {
  queueMicrotask(() => At([...Rt.values()].at(-1) ?? null));
}
function Ut(e) {
  let t = {};
  return (
    Rt.set(t, e),
    Ht(),
    () => {
      Rt.delete(t);
      Ht();
    }
  );
}
function Wt(e, t) {
  if (!(e.cues[t] === void 0 || Bt() || performance.now() - zt < Lt)) {
    if (((zt = performance.now()), navigator.locks === void 0)) {
      X(e, t);
      return;
    }
    navigator.locks.request("theme-sound-moment", { ifAvailable: !0 }, async (n) => {
      if (n !== null) {
        X(e, t);
        await _(Lt);
      }
    });
  }
}
var tn = { low: 0.5, medium: 0.78, high: 1 };
export {
  ke as parseThemeSound,
  X as playCue,
  Wt as playMoment,
  Ut as holdAmbience,
  kt as loadCues,
  Ot as setSoundVolume,
  Mt as hushCues,
  Pt as resumeSound,
  tt as retrySound,
  Ft as isSoundBlocked,
  It as onSoundBlocked,
  nt as isSoundHalted,
  rt as onSoundHalted,
  Z as soundSettings,
  tn as SOUND_VOLUMES,
};
