// Ported from Claude Desktop 7.37095.0 (pretty/c95e4d2cf-BIj2DkPt.js `Hi` to `sa`, `Oa`, `ti`): which
// Svgs may move on their own, how a backdrop tree is stilled, the moving markup `ni` plays, and the
// frost `ni` paints. Re-port, never hand-edit. Changes: shimmed imports. Types: the .d.ts.
import { sha256 as Ge } from "@noble/hashes/sha2.js";
import { bytesToHex as Ue, utf8ToBytes as We } from "@noble/hashes/utils.js";
import { setCssText as Ft } from "./desktopBackdropShared.js";
import {
  checkSvg as jr,
  createFrost as Nr,
  isWithinLimits as Pr,
  withShaderAsSvg as Lr,
} from "./desktopMovingBackdrop.js";
function ti() {
  let e = new OffscreenCanvas(1, 1),
    t = e.getContext("2d", { alpha: !1 }),
    n,
    r = -1 / 0,
    i = (e) => e - r >= 60;
  function a() {
    n?.close();
    n = void 0;
    r = -1 / 0;
  }
  return {
    paint: (o, s, c, l) => {
      let u = o.closest("[data-engine-glass]");
      if (t === null || t.isContextLost() || u === null) a();
      else if (!l(i(c), s !== null, !n)) return;
      else if (s === null) r = -1 / 0;
      else
        try {
          r = c;
          if (e.width !== s.width) {
            [e.width, e.height] = [s.width, s.height];
          }
          t.putImageData(s, 0, 0);
          n ??= Nr(u, o);
          n.paint(e, o.naturalWidth, o.naturalHeight);
        } catch {
          a();
        }
    },
    isDue: i,
    close: a,
  };
}
var Hi = new Set(
    "07cfa310992fa049542e39064a4ef1bd591a86bf2542af4b6ea025cd7d904430.10f296ba19aec1d7b08a2b2e9f167a695f6038bd7407449bd6212de8d90994c6.11a01529d0d3e944ac38203b454aaad02abafbd3ca4941ee155248055564831a.17da6a7f73d0196701ab44d6cf7d0964568cca5233462ee12cabf69f9e9f4df0.1ac4f0236fb5561ac71afb42ec88c27b87a04b51ded74bda6d64462dc4ece58b.230ba38b964be013a737d3e7138212a551f31aa05df14bb70016bece63679542.23239df10334347496f5c0812003a1ad56ed55f8881175d036a8985dcd1219e8.23a08e919a95bf5d310ff47225bc1c8b454cba1cfd1594148864993103fbe2d5.2689023b481593f389b5bd5e2e80e391eb5524c59762c5ec9717b24dfbe49029.2cefe11fd48ec667c39660255e9a25bd007f99bf97964fe5a7c38ad5822e1c1e.2d7d34068fb9fa94ab20620757ca64b83707ccef45c9cedc2a21524fc91221dd.35f10df406974d030e6559fc7747ccb59326de23aa688f611b41ba44e7b7a866.361b8b6b096a21227a5eba37b34ff8384133c2abb1783bcd2035a1b0e6a97867.4628e0d81d4f37e20dbc21ad7808bff709549f695f5b9f82725cdffc5d4a9fc3.47d695c61ec7b38e93f942c42cccf4fe636bb1db012dc077fdada16e8cc98cb7.4bff1b28f6f5040151dfa531b9bf0cf08789a98249d2d678616f345eaad41b36.4c23bddd36e29c78e50a086a2a8f9232bdac7fead18276ca7974193dd4cd4788.59fc2796d877ccf30a1a93456e0cce66a7377a21e3df1fea99c39d1fddf2bd73.5aabfcb8db9250bf9e85bd4423112deeb320f303af125ae17c6722cbac63f1c6.64b86ab56eb156d6d2b561d7e15fc771d0e3fa1dd44a37b5cc998dff7c4ca44a.6ce32cb53dd5b71e7a8ff4baff078fc9a3ced57953668f4a4a959421d140958f.6cfd5529be54baf145bfc7e2d7ed4855fede86ee528be491f14de228fbe365e7.6e9b029b7cfa8f25d4a726288b8066e7eee8457fe215c662302068ac80e44478.740e833206b1d2a7487fe08e68a4007fb34c58b580225604a275f5fb14153700.75d2da0b6dac47c370eb163886e0be3d0dce743e88e42a00a2c335372dd1f16a.77c86fbfbbeb9ec9b8206a5ce64256df947b3c1aef4b8cc252539160cceb8b03.80f3686122e12eb7c5a1c24fda4286cd8d4857fef96a7dd246415936e0b3d71b.891b0d57e1bab8a0f6aef57f2d8c31da6573281fa00e6a2f3603cacf319caa12.8e30183af5cc5b013a9cb10652bd2cb3caca005bb90afd496a9b99e5adbef2f1.90aeff46e29a25e6923350174b7b283c2d3591cf626a2f98a10dc86d0d22d258.9101e6da0cebe9f1e9ecc3da155b526bdf6c112ffdfb03123a70c69daf2561c5.93027f97b28ebcff0638f6bea33d4b7df2c5d40e9acd5306ed42fde24931882a.98eb20e949df65b37557c275da811d1ae68736148b607b048af8d9849a825f91.993cf804f2dec7a9ca77166c8cfa35dde486bd5d9271fead978da8883db8c9d5.9bfe55870ac795c98a394f8c62367e87e3e4c05089db8175ac506f3c4f6f548f.bd7205d972501e12eb3815c1dc25d557bdacd3b68a23e0425adaf4757fb7ad48.c1d01d52c56c2277900c579bc43560e53b878d1396deb7e9840a58aeaadf00e0.cc2c0a946f1e07682c6869b8956407fc5cebad232c09d28f21ef8aec2b703b16.ccf9dd0dc40858cfd3162084732fc50d68eca256a9923102f8391983ec8b8213.eff3dd33128d5999b8889f4ef7b26a150a9977fd27c76a464dfe3515710c78d1.f712b5fa49af1658f0d15f405251273be980f13b680768ce6f4225feee1623c2".split(
      ".",
    ),
  ),
  Ui = new Map();
function Wi(e) {
  let t = e;
  for (; t.type === "Box";) {
    let e = t.children?.length === 1 ? t.children[0] : void 0;
    if (e === void 0 || typeof e == "string") return;
    t = e;
  }
  return t.type === "Svg" ? t.props.source : void 0;
}
function Gi(e) {
  let t = Wi(e);
  if (t === void 0) return !1;
  let n = Ui.get(t);
  if (n !== void 0) return n;
  let r = Hi.has(Ue(Ge(We(t))));
  return (Ui.size >= 16 && Ui.clear(), Ui.set(t, r), r);
}
var Ki = new Set(["Box", "Text", "Svg"]),
  qi = new Set([
    "animate",
    "animatecolor",
    "animatemotion",
    "animatetransform",
    "discard",
    "mpath",
    "set",
  ]),
  Ji = new Set([
    "CSSContainerRule",
    "CSSLayerBlockRule",
    "CSSMediaRule",
    "CSSNestedDeclarations",
    "CSSScopeRule",
    "CSSStyleRule",
    "CSSSupportsRule",
  ]),
  Yi = /^(?:-[a-z]+-)?(?:animation|transition)(?:-|$)/;
function Xi(e) {
  e.removeProperty("color-scheme");
  if (e.getPropertyValue("color-scheme") !== "") {
    e.setProperty("--stand-in-color-scheme", "light dark", "important");
  }
  for (let t of Array.from(e)) {
    if (Yi.test(t.toLowerCase())) {
      e.removeProperty(t);
    }
  }
}
function Zi(e) {
  for (let t = e.cssRules.length - 1; t >= 0; t--) {
    let n = e.cssRules[t];
    if (n === void 0 || !Ji.has(n.constructor.name)) {
      e.deleteRule(t);
    } else {
      if ("style" in n) {
        Xi(n.style);
      }
      if ("cssRules" in n) {
        Zi(n);
      }
    }
  }
}
function Qi(e) {
  let t = new CSSStyleSheet();
  return (t.replaceSync(e), Zi(t), Array.from(t.cssRules, (e) => e.cssText).join(""));
}
function $i(e) {
  let t = e.getAttribute("style");
  if (t !== null) {
    Ft(e, t);
    Xi(e.style);
    if (e.style.length === 0) {
      e.removeAttribute("style");
    }
  }
}
function ea(e) {
  if (!(e instanceof SVGElement && !qi.has(e.localName.toLowerCase()))) {
    e.remove();
    return;
  }
  if (e.localName === "style") {
    e.textContent = Qi(e.textContent ?? "");
  }
  $i(e);
}
function ta(e) {
  if (e.length > 131072) return null;
  let { body: t } = new DOMParser().parseFromString(e, "text/html"),
    n = Array.from(t.childNodes).filter(
      (e) =>
        e.nodeType === Node.ELEMENT_NODE ||
        (e.nodeType === Node.TEXT_NODE && e.textContent?.trim()),
    ),
    [r] = n;
  if (!(
    n.length === 1 &&
    r instanceof Element &&
    r.namespaceURI === "http://www.w3.org/2000/svg" &&
    r.localName === "svg"
  ))
    return null;
  for (let e of [r, ...r.querySelectorAll("*")]) ea(e);
  return r.outerHTML.replaceAll("--stand-in-color-scheme", "color-scheme");
}
function na(e) {
  try {
    let t = e;
    for (let e = 0; e < 3; e++) {
      let e = ta(t);
      if (e === null || e === t) return e;
      t = e;
    }
    return null;
  } catch {
    return null;
  }
}
function ra(e) {
  if (!Ki.has(e.type)) return null;
  if (e.type === "Svg") {
    let { source: t } = e.props,
      n = Pr(t) ? na(t) : null;
    return n === null ? null : { ...e, props: { ...e.props, source: n, isInteractive: !0 } };
  }
  let t = "hover" in e ? { ...e, hover: void 0 } : e;
  if (!("children" in t) || t.children === void 0) return t;
  let n = t.children.flatMap((e) => {
    let t = typeof e == "string" ? e : ra(e);
    return t === null ? [] : [t];
  });
  return { ...t, children: n };
}
function ia(e) {
  return ra(e) ?? { type: "Box", children: [] };
}
function aa(e) {
  return e.type === "Svg"
    ? { ...e, props: { ...e.props, isInteractive: !0 } }
    : e.type === "Box" && e.children !== void 0
      ? {
          ...e,
          hover: void 0,
          children: e.children.map((e) => (typeof e == "string" ? e : aa(e))),
        }
      : e;
}
function oa(e) {
  return Gi(e) ? aa(e) : ia(e);
}
function sa(e) {
  let t = Gi(e) ? void 0 : Wi(e),
    n = t === void 0 ? null : jr(t);
  return n?.isMoving === !0 ? n.markup : null;
}
function Oa(e) {
  return (t) => {
    let n = Lr(t);
    return n === t ? e(t) : ia(n);
  };
}
export {
  ti as createImageFrost,
  Wi as loneSvgSource,
  ia as stillTree,
  oa as movingTree,
  sa as movingMarkup,
  Oa as shapeWith,
};
