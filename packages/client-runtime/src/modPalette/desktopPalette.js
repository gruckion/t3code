// Ported from Claude Desktop 7.37095.0 (pretty/c0ed2c5a3-themeparse.js): the palette parser, the
// graph that derives every --cds-* token, and the 3:1 contrast refusal. Re-port, never hand-edit.
// Changes: shimmed imports, unused helpers cut, em dashes in two messages made colons, Xc's labels cut.
const e = (error) => error;
const t = { LOCAL_SESSION: "local-session" };
const n = { warn: (_scope, message) => console.warn(message) };
const r = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
// Desktop's code highlighting themes (`Xc` in shared-160), which a palette's codeTheme may name.
const i = [
  { value: "claude-light", mode: "light" },
  { value: "claude-dark", mode: "dark" },
  { value: "github-light", mode: "light" },
  { value: "github-dark", mode: "dark" },
  { value: "github-dark-dimmed", mode: "dark" },
  { value: "github-light-high-contrast", mode: "light" },
  { value: "github-dark-high-contrast", mode: "dark" },
  { value: "pierre-light", mode: "light" },
  { value: "pierre-dark", mode: "dark" },
  { value: "vscode-light", mode: "light" },
  { value: "vscode-dark", mode: "dark" },
  { value: "one-dark-pro", mode: "dark" },
  { value: "one-light", mode: "light" },
  { value: "dracula", mode: "dark" },
  { value: "dracula-soft", mode: "dark" },
  { value: "catppuccin-latte", mode: "light" },
  { value: "catppuccin-mocha", mode: "dark" },
  { value: "nord", mode: "dark" },
  { value: "solarized-dark", mode: "dark" },
  { value: "solarized-light", mode: "light" },
  { value: "vitesse-dark", mode: "dark" },
  { value: "vitesse-light", mode: "light" },
  { value: "min-dark", mode: "dark" },
  { value: "min-light", mode: "light" },
  { value: "monokai", mode: "dark" },
  { value: "tokyo-night", mode: "dark" },
  { value: "night-owl", mode: "dark" },
  { value: "rose-pine", mode: "dark" },
  { value: "rose-pine-dawn", mode: "light" },
  { value: "ayu-dark", mode: "dark" },
  { value: "slack-dark", mode: "dark" },
  { value: "slack-ochin", mode: "light" },
];
var o = [
    [
      "gray-",
      "0 10 20 30 40 50 60 70 80 90 100 150 200 250 300 350 400 450 500 550 600 650 700 750 800 810 820 830 840 850 860 870 880 890 900",
    ],
    ["role-accent-", "50 100 250 300 400 450 600 700 800 850 fill fill-hover on", 1],
    ["role-danger-", "100 250 300 400 450 600 700 800 fill fill-hover on", 1],
    ["role-success-", "100 250 400 450 600 700 800 fill fill-hover on", 1],
    ["role-warning-", "100 200 250 300 600 700 800 fill fill-hover on", 1],
    ["role-pro-", "100 250 300 400 450 600 700 800 fill fill-hover on", 1],
    ["role-tooltip-", "bg fg", 1],
    ["fill-git-", "added modified"],
    ["text-git-", "added removed modified merged closed conflicting draft"],
  ],
  s = {
    light:
      "fffffffcfcfbf9f9f7f6f6f4f3f3f0f0efecedece8eae9e4e7e6e1e4e3dde1e0d9d2d1c7c3c2b7b4b3a8a5a49a97958d8987817b79746d6b675f5e5a52514e4544423838352c2c2a20201f1e1e1d1c1c1b1a1a191818171515151313131111110f0f0f0d0d0d0b0b0be7f2fccce3fd84b9f36aabf1338ced257de01757ac0e3d7e02244e021833257de02370cdfffffffbd4d4f49090f17778ec4647dc3c3da42528761a1c470f10c83839b62e30ffffffcaecc872d0710aac2310a122006c100a4d10142a1310a122008a17fffffff9dca4fbb315f2a600e49c06794c02563301331d00fbb315e49c06442800e4deffb8abf7a89af08873e9785ee85437b83a2684221551785ee86a4ce2ffffff0b0b0bffffff1a86338b751c1e9e3ccd205498801f8e6bd9ff3a30c5621b737373",
    darkFrom: 56,
    dark: "dc3c3dc83839ffffffcaecc872d0710aac2310a122006c100a4d10142a1310a122008a17fffffff9dca4fbb315f2a600e49c06794c02563301331d00fbb315e49c06442800e4deffb8abf7a89af08873e9785ee85437b83a2684221551785ee86a4ce2ffffff0b0b0bffffff32d74bffd01432d74bff2c56ffd014b796ffff6159fa832ea6a6a6",
  },
  l = {},
  u = [
    "fill-git-modified-hover",
    "fill-git-merged-hover",
    "fill-git-closed-hover",
    "fill-git-conflicting",
    "fill-git-conflicting-hover",
    "fill-git-draft-hover",
    "fill-git-added-hover",
    "fill-git-removed-hover",
    "fill-git-merged",
    "fill-git-closed",
  ];
function d(e, t, n = l) {
  if (Object.hasOwn(e, t)) return e[t];
  for (let [r, i] of Object.entries(n)) if (i === t && Object.hasOwn(e, r)) return e[r];
}
function f(e, t = !1) {
  return e.groups.flatMap(([e, n, r]) => (t && r === 1 ? [] : n.split(" ").map((t) => e + t)));
}
function p(e, t) {
  let { light: n, darkFrom: r, dark: i } = e.stock,
    a = t === "light" ? n : n.slice(0, r * 6) + i;
  return Object.fromEntries(f(e).map((e, t) => [e, "#" + a.slice(t * 6, t * 6 + 6)]));
}
var m = /^[a-z][a-z0-9-]{0,31}$/,
  h = /^#[0-9a-f]{6}$/i,
  ee = /^[a-z0-9][a-z0-9._-]{0,63}$/i,
  g = (e) => typeof e == "string" && m.test(e),
  _ = (e) => typeof e == "string" && h.test(e),
  v = (e) => typeof e == "string" && ee.test(e);
function y(e) {
  let t = "an object";
  try {
    t =
      typeof e == "string" || (typeof e == "object" && e)
        ? (JSON.stringify(e) ?? String(e))
        : String(e);
  } catch {}
  return t.length > 40 ? t.slice(0, 37) + "..." : t;
}
function te(t, n) {
  if (!_(t))
    throw e(
      Error(`${n} is ${y(t)}. Theme colors are six-digit hex, like #1e1e2e.`),
      ["", " is ", ". Theme colors are six-digit hex, like #1e1e2e."],
      "partial",
    );
}
var x = { groups: o, stock: s },
  C = () => f(x),
  ne = (e) => p(x, e),
  w = {
    border: "alpha-2",
    "alpha-2": "@neutral-900/10",
    "neutral-900": ["gray-900", "gray-0"],
    "border-accent": ["role-accent-250", "role-accent-700"],
    "border-danger": ["role-danger-250", "role-danger-700"],
    "border-success": ["role-success-250", "role-success-700"],
    "border-warning": ["role-warning-250", "role-warning-700"],
    "border-pro": ["role-pro-250", "role-pro-700"],
    "border-git-added": "color-mix(in srgb, {text-git-added} 40%, transparent)",
    "border-git-removed": "color-mix(in srgb, {text-git-removed} 40%, transparent)",
    "border-git-modified": "color-mix(in srgb, {text-git-modified} 40%, transparent)",
    "border-git-merged": "color-mix(in srgb, {text-git-merged} 40%, transparent)",
    "border-git-closed": "color-mix(in srgb, {text-git-closed} 40%, transparent)",
    "border-git-conflicting": "color-mix(in srgb, {text-git-conflicting} 40%, transparent)",
    "border-git-draft": "color-mix(in srgb, {text-git-draft} 40%, transparent)",
    "border-strong": "alpha-3",
    "alpha-3": "@neutral-900/20",
    "border-stronger": "@neutral-900/40",
    "shadow-sm": "0 1px 2px 0 {@gray-900/6}, 0 2px 8px 0 {shadow-color}",
    "shadow-color": ["@gray-900/8", "'rgba(0, 0, 0, 0.24)"],
    "shadow-md": "0 2px 4px 0 {@gray-900/7}, 0 6px 16px 0 {shadow-color}",
    "shadow-lg": "0 4px 8px 0 {@gray-900/8}, 0 12px 28px -2px {shadow-color}",
    "shadow-drop-ring": "inset 0 0 0 2px {fill-accent}",
    "fill-accent": "role-accent-fill",
    "shadow-drop-ring-danger": "inset 0 0 0 2px {fill-danger}",
    "fill-danger": "role-danger-fill",
    "shadow-drop-glow": "inset 0 0 24px -2px {@fill-accent/20}",
    "shadow-drop-glow-danger": "inset 0 0 24px -2px {@fill-danger/20}",
    "ring-color": ["border", "alpha-2"],
    "focus-shadow": [
      "inset 0 0 0 1px {page-bg}, 0 0 0 1px {fill-accent}, 0 0 6px 1px {bg-accent}",
      "inset 0 0 0 1px {page-bg}, 0 0 0 1px {fill-accent}, 0 0 6px 1px {@role-accent-600/60}",
    ],
    "page-bg": "surface-0",
    "surface-0": ["gray-20", "gray-900"],
    "bg-accent": "@role-accent-450/12",
    "focus-shadow-danger": [
      "inset 0 0 0 1px {page-bg}, 0 0 0 1px {fill-danger}, 0 0 6px 1px {bg-danger}",
      "inset 0 0 0 1px {page-bg}, 0 0 0 1px {fill-danger}, 0 0 6px 1px {@role-danger-600/60}",
    ],
    "bg-danger": ["@role-danger-450/12", "@role-danger-450/20"],
    "pictogram-highlight-default": ["gray-80", "gray-650"],
    "neutral-0": ["gray-0", "gray-900"],
    "neutral-10": ["gray-10", "gray-890"],
    "neutral-20": ["gray-20", "gray-880"],
    "neutral-30": ["gray-30", "gray-870"],
    "neutral-40": ["gray-40", "gray-860"],
    "neutral-50": ["gray-50", "gray-850"],
    "neutral-60": ["gray-60", "gray-840"],
    "neutral-70": ["gray-70", "gray-830"],
    "neutral-80": ["gray-80", "gray-820"],
    "neutral-90": ["gray-90", "gray-810"],
    "neutral-100": ["gray-100", "gray-800"],
    "neutral-150": ["gray-150", "gray-750"],
    "neutral-200": ["gray-200", "gray-700"],
    "neutral-250": ["gray-250", "gray-650"],
    "neutral-300": ["gray-300", "gray-600"],
    "neutral-350": ["gray-350", "gray-550"],
    "neutral-400": ["gray-400", "gray-500"],
    "neutral-450": "gray-450",
    "neutral-500": ["gray-500", "gray-400"],
    "neutral-550": ["gray-550", "gray-350"],
    "neutral-600": ["gray-600", "gray-300"],
    "neutral-650": ["gray-650", "gray-250"],
    "neutral-700": ["gray-700", "gray-200"],
    "neutral-750": ["gray-750", "gray-150"],
    "neutral-800": ["gray-800", "gray-100"],
    "neutral-810": ["gray-810", "gray-90"],
    "neutral-820": ["gray-820", "gray-80"],
    "neutral-830": ["gray-830", "gray-70"],
    "neutral-840": ["gray-840", "gray-60"],
    "neutral-850": ["gray-850", "gray-50"],
    "neutral-860": ["gray-860", "gray-40"],
    "neutral-870": ["gray-870", "gray-30"],
    "neutral-880": ["gray-880", "gray-20"],
    "neutral-890": ["gray-890", "gray-10"],
    "alpha-0": "@neutral-900/0",
    "alpha-1": "@neutral-900/5",
    "alpha-4": "@neutral-900/35",
    "alpha-5": "@neutral-900/50",
    "alpha-6": "@neutral-900/60",
    "alpha-7": "@neutral-900/70",
    "alpha-8": "@neutral-900/85",
    "alpha-9": "@neutral-900/95",
    "surface-1": ["gray-10", "gray-850"],
    "surface-2": ["gray-0", "gray-830"],
    "surface-3": ["gray-0", "gray-800"],
    "surface-popover": "surface-3",
    "surface-panel": "surface-2",
    "fill-accent-hover": "role-accent-fill-hover",
    "fill-danger-hover": "role-danger-fill-hover",
    "fill-success": "role-success-fill",
    "fill-success-hover": "role-success-fill-hover",
    "fill-warning": "role-warning-fill",
    "fill-warning-hover": "role-warning-fill-hover",
    "fill-pro": "role-pro-fill",
    "fill-pro-hover": "role-pro-fill-hover",
    "fill-git-removed": "text-git-removed",
    "fill-primary": "neutral-900",
    "fill-primary-hover": ["neutral-750", "gray-100"],
    "fill-secondary": ["alpha-1", "alpha-2"],
    "fill-secondary-hover": ["@neutral-900/7.4", "@neutral-900/14"],
    "fill-secondary-ring": ["border", "'transparent"],
    "fill-secondary-pressed-ring": "border",
    "fill-field": ["'hsl(0 0% 100% / 0.5)", "alpha-1"],
    "fill-field-ring": "border",
    "fill-ghost-hover": ["alpha-1", "@neutral-900/7.5"],
    "fill-ghost-selected": ["alpha-2", "@neutral-900/15"],
    "fill-disabled": "alpha-1",
    "fill-control": "alpha-2",
    "fill-control-hover": "alpha-3",
    "bg-accent-muted": "color-mix(in srgb, {fill-accent} 10%, transparent)",
    "bg-success": ["@role-success-450/14", "@role-success-450/12"],
    "bg-warning": ["@role-warning-200/12", "@role-warning-200/8"],
    "bg-pro": "@role-pro-450/12",
    "bg-tint-red-opaque": "^surface-1/220,60,61/12",
    "bg-tint-orange-opaque": ["^surface-1/210,95,37/14", "^surface-1/210,95,37/12"],
    "bg-tint-yellow-opaque": ["^surface-1/251,179,21/12", "^surface-1/251,179,21/8"],
    "bg-tint-green-opaque": ["^surface-1/16,161,34/14", "^surface-1/16,161,34/12"],
    "bg-tint-aqua-opaque": ["^surface-1/1,156,127/14", "^surface-1/1,156,127/12"],
    "bg-tint-blue-opaque": "^surface-1/37,125,224/12",
    "bg-tint-violet-opaque": "^surface-1/120,94,232/12",
    "bg-tint-magenta-opaque": "^surface-1/206,68,125/12",
    "bg-git-added": "color-mix(in srgb, {text-git-added} 20%, transparent)",
    "bg-git-removed": "color-mix(in srgb, {text-git-removed} 20%, transparent)",
    "bg-git-modified": "color-mix(in srgb, {text-git-modified} 20%, transparent)",
    "bg-git-merged": "color-mix(in srgb, {text-git-merged} 20%, transparent)",
    "bg-git-closed": "color-mix(in srgb, {text-git-closed} 20%, transparent)",
    "bg-git-conflicting": "color-mix(in srgb, {text-git-conflicting} 20%, transparent)",
    "bg-git-draft": "color-mix(in srgb, {text-git-draft} 20%, transparent)",
    "bg-highlight": "color-mix(in srgb, {fill-warning} 33%, transparent)",
    "bg-editor-canvas": "neutral-60",
    "bg-editor-highlight-yellow": "bg-highlight",
    "bg-editor-highlight-gray": "color-mix(in srgb, {gray-300} 33%, transparent)",
    "bg-editor-collaborator-6": "color-mix(in srgb, {editor-collaborator-6} 22%, transparent)",
    "editor-collaborator-6": "gray-500",
    "bg-editor-comment": "color-mix(in srgb, {fill-warning} 20%, transparent)",
    "bg-editor-comment-active": "color-mix(in srgb, {fill-warning} 45%, transparent)",
    "bg-neutral": "alpha-1",
    "bg-neutral-hover": "alpha-2",
    "bg-user-message": "bg-neutral",
    "text-accent": ["role-accent-600", "role-accent-300"],
    "text-danger": ["role-danger-600", "role-danger-250"],
    "text-success": ["role-success-600", "role-success-250"],
    "text-warning": ["role-warning-600", "role-warning-300"],
    "text-pro": ["role-pro-600", "role-pro-300"],
    "text-primary": ["neutral-900", "gray-50"],
    "text-secondary": ["neutral-600", "gray-200"],
    "text-muted": ["neutral-400", "gray-400"],
    "text-disabled": "alpha-4",
    "on-primary": "neutral-0",
    "on-accent": "role-accent-on",
    "on-danger": "role-danger-on",
    "on-success": "role-success-on",
    "on-warning": "role-warning-on",
    "on-pro": "role-pro-on",
    "chart-diverging-4": ["gray-50", "gray-700"],
    "chart-muted": ["gray-200", "gray-550"],
    "chart-reference": ["gray-400", "gray-350"],
    "chart-reference-tint": ["@gray-400/15", "@gray-350/15"],
    "chart-grid": "alpha-2",
    "chart-axis": ["gray-200", "gray-700"],
    "chart-baseline": ["gray-200", "gray-700"],
  },
  re = {
    border: ["'rgba(0, 0, 0, 0.08)", "'rgba(255, 255, 255, 0.04)"],
    "border-accent": "'rgba(37, 125, 224, 0.222)",
    "border-danger": "'rgba(220, 60, 61, 0.222)",
    "border-success": ["'rgba(16, 161, 34, 0.256)", "'rgba(16, 161, 34, 0.222)"],
    "border-warning": ["'rgba(251, 179, 21, 0.289)", "'rgba(251, 179, 21, 0.152)"],
    "border-pro": "'rgba(120, 94, 232, 0.222)",
    "ring-color": ["'rgba(0, 0, 0, 0.08)", "'rgba(255, 255, 255, 0.04)"],
    "gray-10": "'#fcfcfc",
    "gray-20": "'#f9f9f9",
    "gray-30": "'#f6f6f6",
    "gray-40": "'#f3f3f3",
    "gray-50": "'#efefef",
    "gray-60": "'#ececec",
    "gray-70": "'#e9e9e9",
    "gray-80": "'#e6e6e6",
    "gray-90": "'#e3e3e3",
    "gray-100": "'#e0e0e0",
    "gray-150": "'#d1d1d1",
    "gray-200": "'#c2c2c2",
    "gray-250": "'#b3b3b3",
    "gray-300": "'#a4a4a4",
    "gray-350": "'#959595",
    "gray-400": "'#878787",
    "gray-450": "'#797979",
    "gray-500": "'#6b6b6b",
    "gray-550": "'#5e5e5e",
    "gray-600": "'#515151",
    "gray-650": "'#444444",
    "gray-700": "'#383838",
    "gray-750": "'#2c2c2c",
    "gray-800": "'#202020",
    "gray-810": "'#1e1e1e",
    "gray-820": "'#1c1c1c",
    "gray-830": "'#1a1a1a",
    "gray-840": "'#181818",
    "surface-1": ["'#ffffff", "'#191919"],
    "surface-2": ["'#ffffff", "'#1f1f1f"],
    "surface-3": ["'#ffffff", "'#1f1f1f"],
    "surface-popover": ["'#ffffff", "'#303030"],
    "fill-primary": ["'#191919", "'#efefef"],
    "fill-primary-hover": ["'#3c3c3c", "'#d7d7d7"],
    "fill-secondary": ["'rgba(0, 0, 0, 0.05)", "'rgba(255, 255, 255, 0.15)"],
    "fill-secondary-hover": ["'rgba(0, 0, 0, 0.074)", "'rgba(255, 255, 255, 0.214)"],
    "fill-secondary-ring": ["'rgba(11, 11, 11, 0.1)", "'transparent"],
    "fill-secondary-pressed-ring": ["'rgba(11, 11, 11, 0.1)", "'rgba(255, 255, 255, 0.1)"],
    "fill-ghost-hover": ["'rgba(0, 0, 0, 0.05)", "'rgba(255, 255, 255, 0.075)"],
    "fill-ghost-selected": ["'rgba(0, 0, 0, 0.1)", "'rgba(255, 255, 255, 0.15)"],
    "fill-disabled": ["'rgba(0, 0, 0, 0.025)", "'rgba(255, 255, 255, 0.05)"],
    "bg-neutral-hover": ["'rgba(0, 0, 0, 0.075)", "'rgba(255, 255, 255, 0.075)"],
    "text-danger": ["'#a42528", "'#fa8080"],
    "text-success": ["'#006c10", "'#53c556"],
    "text-warning": ["'#895902", "'#e49c06"],
    "text-primary": ["'rgba(0, 0, 0, 0.9)", "'rgba(255, 255, 255, 0.93)"],
    "text-secondary": ["'rgba(0, 0, 0, 0.6)", "'rgba(255, 255, 255, 0.57)"],
    "text-muted": ["'rgba(0, 0, 0, 0.465)", "'rgba(255, 255, 255, 0.4)"],
    "on-primary": ["'#ffffff", "'#191919"],
  },
  T = [
    ["border", "surface-0", "UI"],
    ["border", "surface-1", "UI"],
    ["border", "surface-2", "UI"],
    ["border", "surface-3", "UI"],
    ["border-accent", "bg-accent", "UI"],
    ["border-danger", "bg-danger", "UI"],
    ["border-success", "bg-success", "UI"],
    ["border-warning", "bg-warning", "UI"],
    ["border-pro", "bg-pro", "UI"],
    ["border-strong", "surface-0", "UI"],
    ["border-strong", "surface-1", "UI"],
    ["border-strong", "surface-2", "UI"],
    ["border-strong", "surface-3", "UI"],
    ["border-stronger", "surface-0", "UI"],
    ["border-stronger", "surface-1", "UI"],
    ["border-stronger", "surface-2", "UI"],
    ["border-stronger", "surface-3", "UI"],
    ["ring-color", "surface-0", "UI"],
    ["ring-color", "surface-1", "UI"],
    ["ring-color", "surface-2", "UI"],
    ["ring-color", "surface-3", "UI"],
    ["fill-accent", "surface-0", "UI"],
    ["fill-accent", "surface-1", "UI"],
    ["fill-accent", "surface-2", "UI"],
    ["fill-accent", "surface-3", "UI"],
    ["fill-danger", "surface-0", "UI"],
    ["fill-danger", "surface-1", "UI"],
    ["fill-danger", "surface-2", "UI"],
    ["fill-danger", "surface-3", "UI"],
    ["fill-success", "surface-0", "UI"],
    ["fill-success", "surface-1", "UI"],
    ["fill-success", "surface-2", "UI"],
    ["fill-success", "surface-3", "UI"],
    ["fill-warning", "surface-0", "UI"],
    ["fill-warning", "surface-1", "UI"],
    ["fill-warning", "surface-2", "UI"],
    ["fill-warning", "surface-3", "UI"],
    ["fill-pro", "surface-0", "UI"],
    ["fill-pro", "surface-1", "UI"],
    ["fill-pro", "surface-2", "UI"],
    ["fill-pro", "surface-3", "UI"],
    ["fill-primary", "surface-0", "UI"],
    ["fill-primary", "surface-1", "UI"],
    ["fill-primary", "surface-2", "UI"],
    ["fill-primary", "surface-3", "UI"],
    ["fill-secondary-ring", "surface-0", "UI"],
    ["fill-secondary-ring", "surface-1", "UI"],
    ["fill-secondary-ring", "surface-2", "UI"],
    ["fill-secondary-ring", "surface-3", "UI"],
    ["fill-secondary-pressed-ring", "surface-0", "UI"],
    ["fill-secondary-pressed-ring", "surface-1", "UI"],
    ["fill-secondary-pressed-ring", "surface-2", "UI"],
    ["fill-secondary-pressed-ring", "surface-3", "UI"],
    ["fill-field-ring", "surface-0", "UI"],
    ["fill-field-ring", "surface-1", "UI"],
    ["fill-field-ring", "surface-2", "UI"],
    ["fill-field-ring", "surface-3", "UI"],
    ["text-accent", "surface-0", "AA"],
    ["text-accent", "surface-1", "AA"],
    ["text-accent", "surface-2", "AA"],
    ["text-accent", "surface-3", "AA"],
    ["text-accent", "bg-accent", "AA"],
    ["text-accent", "bg-tint-blue=rgba(37, 125, 224, 0.12)", "AA"],
    ["text-accent", "tooltip-bg", "AA", 0, 1],
    ["text-danger", "surface-0", "AA"],
    ["text-danger", "surface-1", "AA"],
    ["text-danger", "surface-2", "AA"],
    ["text-danger", "surface-3", "AA"],
    ["text-danger", "bg-danger", "AA"],
    ["text-danger", "bg-tint-red=rgba(220, 60, 61, 0.12)", "AA"],
    ["text-danger", "bg-tint-blue=rgba(37, 125, 224, 0.12)", "AA"],
    ["text-success", "surface-0", "AA"],
    ["text-success", "surface-1", "AA"],
    ["text-success", "surface-2", "AA"],
    ["text-success", "surface-3", "AA"],
    ["text-success", "bg-success", "AA"],
    ["text-warning", "surface-0", "AA"],
    ["text-warning", "surface-1", "AA"],
    ["text-warning", "surface-2", "AA"],
    ["text-warning", "surface-3", "AA"],
    ["text-warning", "bg-warning", "AA"],
    ["text-warning", "bg-tint-yellow=rgba(251, 179, 21, 0.12)|rgba(251, 179, 21, 0.08)", "AA"],
    ["text-pro", "surface-0", "AA"],
    ["text-pro", "surface-1", "AA"],
    ["text-pro", "surface-2", "AA"],
    ["text-pro", "surface-3", "AA"],
    ["text-pro", "bg-pro", "AA"],
    ["text-pro", "bg-tint-violet=rgba(120, 94, 232, 0.12)", "AA"],
    ["text-tint-red=#a42528|#f17778", "bg-tint-red=rgba(220, 60, 61, 0.12)", "AA"],
    [
      "text-tint-orange=#90370f|#f18a59",
      "bg-tint-orange=rgba(210, 95, 37, 0.14)|rgba(210, 95, 37, 0.12)",
      "AA",
    ],
    [
      "text-tint-yellow=#895902|#e49c06",
      "bg-tint-yellow=rgba(251, 179, 21, 0.12)|rgba(251, 179, 21, 0.08)",
      "AA",
    ],
    [
      "text-tint-green=#006c10|#53c556",
      "bg-tint-green=rgba(16, 161, 34, 0.14)|rgba(16, 161, 34, 0.12)",
      "AA",
    ],
    [
      "text-tint-aqua=#006458|#2bc6a5",
      "bg-tint-aqua=rgba(1, 156, 127, 0.14)|rgba(1, 156, 127, 0.12)",
      "AA",
    ],
    ["text-tint-blue=#1757ac|#6aabf1", "bg-tint-blue=rgba(37, 125, 224, 0.12)", "AA"],
    ["text-tint-violet=#5437b8|#a89af0", "bg-tint-violet=rgba(120, 94, 232, 0.12)", "AA"],
    ["text-tint-magenta=#902552|#ee7fac", "bg-tint-magenta=rgba(206, 68, 125, 0.12)", "AA"],
    ["text-git-added", "surface-1", "AA"],
    ["text-git-added", "bg-git-added", "AA"],
    ["text-git-removed", "surface-1", "AA"],
    ["text-git-removed", "bg-git-removed", "AA"],
    ["text-git-modified", "surface-1", "AA"],
    ["text-git-modified", "bg-git-modified", "AA"],
    ["text-git-merged", "surface-1", "AA"],
    ["text-git-merged", "bg-git-merged", "AA"],
    ["text-git-closed", "surface-1", "AA"],
    ["text-git-closed", "bg-git-closed", "AA"],
    ["text-git-conflicting", "surface-1", "AA"],
    ["text-git-conflicting", "bg-git-conflicting", "AA"],
    ["text-git-draft", "surface-1", "AA"],
    ["text-git-draft", "bg-git-draft", "AA"],
    ["text-primary", "surface-0", "AA"],
    ["text-primary", "surface-1", "AA"],
    ["text-primary", "surface-2", "AA"],
    ["text-primary", "surface-3", "AA"],
    ["text-primary", "fill-secondary", "AA"],
    ["text-primary", "fill-secondary-hover", "AA"],
    ["text-primary", "fill-ghost-hover", "AA"],
    ["text-primary", "fill-ghost-selected", "AA"],
    ["text-primary", "fill-control", "AA"],
    ["text-primary", "fill-field", "AA"],
    ["text-primary", "bg-neutral", "AA"],
    ["text-primary", "bg-neutral-hover", "AA"],
    ["text-primary", "bg-user-message", "AA"],
    ["text-primary", "bg-tint-blue=rgba(37, 125, 224, 0.12)", "AA"],
    ["text-primary", "bg-highlight", "AA"],
    ["text-primary", "bg-editor-comment", "AA"],
    ["text-primary", "bg-editor-comment-active", "AA"],
    ["text-primary", "bg-accent-muted", "AA"],
    ["text-primary", "bg-editor-claude-pending=color-mix(in srgb, #d97757 22%, transparent)", "AA"],
    ["text-primary", "bg-editor-highlight-yellow", "AA"],
    [
      "text-primary",
      "bg-editor-highlight-green=color-mix(in srgb, #53c556 33%, transparent)",
      "AA",
    ],
    ["text-primary", "bg-editor-highlight-blue=color-mix(in srgb, #6aabf1 33%, transparent)", "AA"],
    [
      "text-primary",
      "bg-editor-highlight-magenta=color-mix(in srgb, #ee7fac 33%, transparent)",
      "AA",
    ],
    [
      "text-primary",
      "bg-editor-highlight-violet=color-mix(in srgb, #a89af0 33%, transparent)",
      "AA",
    ],
    ["text-primary", "bg-editor-highlight-gray", "AA"],
    ["text-primary", "segmented-control-track", "AA"],
    ["text-primary", "segmented-control-thumb", "AA"],
    ["text-primary", "radio-group-card-selected", "AA"],
    ["text-primary", "tooltip-bg", "AA", 0, 1],
    ["text-secondary", "surface-0", "AA"],
    ["text-secondary", "surface-1", "AA"],
    ["text-secondary", "surface-2", "AA"],
    ["text-secondary", "surface-3", "AA"],
    ["text-secondary", "fill-secondary", "AA"],
    ["text-secondary", "fill-ghost-hover", "AA"],
    ["text-secondary", "fill-control", "AA"],
    ["text-secondary", "bg-neutral", "AA"],
    ["text-secondary", "bg-danger", "AA"],
    ["text-secondary", "bg-warning", "AA"],
    ["text-secondary", "segmented-control-track", "AA"],
    ["text-secondary", "radio-group-card-selected", "AA"],
    ["text-secondary", "tooltip-bg", "AA", 0, 1],
    ["text-muted", "surface-0", "AA"],
    ["text-muted", "surface-1", "AA"],
    ["text-muted", "surface-2", "AA"],
    ["text-muted", "surface-3", "AA"],
    ["text-muted", "fill-field", "AA"],
    ["text-muted", "fill-ghost-hover", "AA"],
    ["text-muted", "fill-secondary", "AA"],
    ["text-muted", "bg-neutral", "AA"],
    ["text-muted", "segmented-control-track", "AA"],
    ["text-muted", "tooltip-bg", "AA", 0, 1],
    ["on-primary", "fill-primary", "AA"],
    ["on-primary", "fill-primary-hover", "AA"],
    ["on-accent", "fill-accent", "AA"],
    ["on-accent", "fill-accent-hover", "AA"],
    ["on-danger", "fill-danger", "AA"],
    ["on-danger", "fill-danger-hover", "AA"],
    ["on-success", "fill-success", "AA"],
    ["on-success", "fill-success-hover", "AA"],
    ["on-warning", "fill-warning", "AA"],
    ["on-warning", "fill-warning-hover", "AA"],
    ["on-pro", "fill-pro", "AA"],
    ["on-pro", "fill-pro-hover", "AA"],
    ["shortcut-cap-ink", "surface-0", "AA"],
    ["shortcut-cap-ink", "surface-1", "AA"],
    ["shortcut-cap-ink", "surface-2", "AA"],
    ["shortcut-cap-ink", "surface-3", "AA"],
    ["shortcut-cap-ink", "fill-secondary", "AA"],
    ["shortcut-cap-ink", "fill-ghost-hover", "AA"],
    ["slider-track", "surface-0", "UI"],
    ["slider-track", "surface-1", "UI"],
    ["slider-track", "surface-2", "UI"],
    ["slider-track", "surface-3", "UI"],
    ["slider-handle", "slider-fill", "UI"],
    ["switch-knob", "fill-accent", "UI"],
    ["switch-knob", "fill-accent-hover", "UI"],
    ["switch-knob", "switch-track", "UI"],
    ["switch-knob", "switch-track-hover", "UI"],
    ["switch-track", "surface-0", "UI"],
    ["switch-track", "surface-1", "UI"],
    ["switch-track", "surface-2", "UI"],
    ["switch-track", "surface-3", "UI"],
    ["switch-track-hover", "surface-0", "UI"],
    ["switch-track-hover", "surface-1", "UI"],
    ["switch-track-hover", "surface-2", "UI"],
    ["switch-track-hover", "surface-3", "UI"],
    ["tooltip-fg", "tooltip-bg", "AA"],
  ],
  E = {
    "tooltip-bg": ["role-tooltip-bg", "surface-3"],
    "segmented-control-track": "alpha-1",
    "segmented-control-thumb": ["surface-popover", "alpha-2"],
    "radio-group-card-selected": ["role-accent-50", "role-accent-850"],
    "shortcut-cap-ink": ["gray-500", "gray-300"],
    "slider-track": "alpha-2",
    "slider-handle": "gray-0",
    "slider-fill": ["alpha-3", "alpha-4"],
    "switch-knob": "gray-0",
    "switch-track": "alpha-3",
    "switch-track-hover": "alpha-4",
    "tooltip-fg": ["role-tooltip-fg", "text-primary"],
  };
function D(e, t, n) {
  let r = (e) => (e <= 0.03928 ? e / 12.92 : ((e + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r(e) + 0.7152 * r(t) + 0.0722 * r(n);
}
var O = { AA: 4.5, UI: 3, AAA: 7 },
  ie = ["surface-0", "surface-1", "surface-2", "surface-3"],
  k = (e) => (e === void 0 ? 1 : e.endsWith("%") ? parseFloat(e) / 100 : Number(e));
function A(e) {
  let t = e.trim(),
    n;
  if ((n = t.match(/^#([0-9a-f]{6})$/i))) {
    let e = parseInt(n[1] ?? "", 16);
    return [(e >> 16) & 255, (e >> 8) & 255, e & 255, 1];
  }
  if (t === "transparent") return [0, 0, 0, 0];
  if (
    (n = t.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/))
  )
    return [Number(n[1]), Number(n[2]), Number(n[3]), k(n[4])];
  if ((n = t.match(/^hsl\(\s*0\s+0%\s+([\d.]+)%\s*\/\s*([\d.]+%?)\s*\)$/))) {
    let e = Math.round(Number(n[1]) * 2.55);
    return [e, e, e, k(n[2])];
  }
  if ((n = t.match(/^color-mix\(in srgb,\s*(#[0-9a-f]{6})\s+([\d.]+)%,\s*transparent\)$/i))) {
    let e = A(n[1] ?? "");
    return e && [e[0], e[1], e[2], Number(n[2]) / 100];
  }
}
var j = (e, t) => [
  e[0] * e[3] + t[0] * (1 - e[3]),
  e[1] * e[3] + t[1] * (1 - e[3]),
  e[2] * e[3] + t[2] * (1 - e[3]),
  1,
];
function M(e, t) {
  let n = D(e[0] / 255, e[1] / 255, e[2] / 255),
    r = D(t[0] / 255, t[1] / 255, t[2] / 255);
  return (Math.max(n, r) + 0.05) / (Math.min(n, r) + 0.05);
}
var N = (e) =>
    "#" + [e[0], e[1], e[2]].map((e) => Math.round(e).toString(16).padStart(2, "0")).join(""),
  ae = (e, t) => (e.over === void 0 ? (t ? [e.against] : ie) : [e.over]);
function P(t, n, r) {
  let { token: i, against: a } = n,
    o = t(i, n.darkScope ? "dark" : r),
    s = t(a, r),
    c = ae(n, s[3] === 1).map((e) => {
      let c = t(e, r);
      if (c[3] !== 1)
        throw Error(
          e === n.over
            ? `${i}, pair against "${a}": "${e}" is see-through in ${r} mode, so the check does not know what is under it. Name an opaque token in \`over\`.`
            : `${e} is see-through in ${r} mode, so a see-through color laid over it (${i} on ${a}) cannot be checked. Make ${e} opaque, or name an opaque token in the pair's \`over\`.`,
        );
      let l = j(s, c),
        u = j(o, l);
      return {
        ratio: M(u, l),
        over: e,
        painted: { token: N(u), against: N(l) },
      };
    });
  if (c.some((e) => !Number.isFinite(e.ratio)))
    throw e(
      Error(
        `${i} on ${a} (${r} mode): the ratio is not a number. One of the colors involved, or the plane under them, has a number the contrast check could not read; check how each is written.`,
      ),
      [
        "",
        " on ",
        " (",
        " mode): the ratio is not a number. One of the colors involved, or the plane under them, has a number the contrast check could not read; check how each is written.",
      ],
      "partial",
    );
  return c.reduce((e, t) => (t.ratio < e.ratio ? t : e));
}
var oe = (e) => Math.floor(e * 10) / 10;
function se(e, t, n) {
  let r = (e) => e.split("=")[0] ?? e,
    i = (e) => (t, n) => {
      let [r = t, i] = t.split("="),
        [a = "", o] = (i ?? "").split("|"),
        s = i === void 0 ? e(r, n) : n === "dark" ? (o ?? a) : a,
        c = s === void 0 ? void 0 : A(s);
      if (c === void 0)
        throw Error(
          s === void 0
            ? `The contrast table names "${r}", which is neither a token a theme moves nor a fixed color. Regenerate src/generated/theme with gen:tokens.`
            : `${r} resolves to ${JSON.stringify(s)} in ${n} mode, which the contrast check cannot read as a color.`,
        );
      return c;
    },
    a = [];
  for (let [o, s, c, l, u] of e) {
    let e = {
      token: o,
      against: s,
      target: c,
      ...(typeof l == "string" ? { over: l } : {}),
      ...(u === 1 ? { darkScope: !0 } : {}),
    };
    for (let l of ["light", "dark"]) {
      let d = P(i(n), e, l).ratio,
        f = P(i(t), e, l),
        p = Math.min(O[c], oe(d));
      if (Math.round(f.ratio * 100) / 100 >= p) continue;
      let m = f.over === s ? r(s) : `${r(s)} over ${r(f.over)}`;
      a.push({
        level: c === "AAA" ? "warning" : "error",
        mode: l,
        token: r(o),
        against: r(s),
        darkScope: u === 1,
        target: O[c],
        over: r(f.over),
        ratio: f.ratio,
        floor: p,
        stock: d,
        message:
          `${r(o)} on ${m} is ${f.ratio.toFixed(2)}:1 in ${l} mode; it needs ${p}:1` +
          (p < O[c]
            ? ` (CDS's stock colors give ${d.toFixed(2)}:1, itself under ${O[c]}:1).`
            : ` (CDS's stock colors: ${d.toFixed(2)}:1).`) +
          (u === 1
            ? " The tooltip uses the dark half's colors in both modes, so change them there."
            : ""),
      });
    }
  }
  return a;
}
var F = [0, 1, 2];
function I(t, n, r) {
  let i = /^#([0-9a-fA-F]{6})$/.exec(r)?.[1];
  if (i === void 0)
    throw e(
      Error(
        `${t}: ref "${n}" resolved to ${JSON.stringify(r)}: expected a 6-digit hex. Chain through a palette stop.`,
      ),
      ["", ': ref "', '" resolved to ', ": expected a 6-digit hex. Chain through a palette stop."],
      "partial",
    );
  let a = parseInt(i, 16);
  return [(a >> 16) & 255, (a >> 8) & 255, a & 255];
}
function L(e, t, n) {
  switch (e.op) {
    case "ref":
      return t(e.ref);
    case "alpha":
      return `rgba(${I("atAlpha", n(e.ref), t(e.ref)).join(", ")}, ${+(e.pct / 100).toFixed(6)})`;
    case "unmix": {
      let r = e.pct / 100,
        i = I("unmix", n(e.ref), t(e.ref));
      return `rgba(${F.map((t) => Math.round(Math.min(255, Math.max(0, (i[t] - e.k[t]) / r)))).join(", ")}, ${r})`;
    }
    case "over": {
      let r = I("over", n(e.ref), t(e.ref));
      return `#${F.map((t) =>
        Math.round((e.top[t] * e.pct + r[t] * (100 - e.pct)) / 100)
          .toString(16)
          .padStart(2, "0"),
      ).join("")}`;
    }
    case "css": {
      let r = e.strings[0] ?? "";
      for (let [i, a] of e.parts.entries()) r += L(a, t, n) + (e.strings[i + 1] ?? "");
      return r;
    }
  }
}
var R = /^[a-z][a-z0-9-]*$/;
function z(e) {
  let t = (e) => {
    let [t = "", n = "", r = ""] = e.slice(1).split("/");
    if (e.startsWith("@")) return { op: "alpha", ref: t, pct: Number(n) };
    if (e.startsWith("~")) {
      let [e = 0, i = 0, a = 0] = n.split(",").map(Number);
      return { op: "unmix", ref: t, k: [e, i, a], pct: Number(r) };
    }
    if (e.startsWith("^")) {
      let [e = 0, i = 0, a = 0] = n.split(",").map(Number);
      return { op: "over", ref: t, top: [e, i, a], pct: Number(r) };
    }
    return { op: "ref", ref: e };
  };
  if (e.startsWith("'")) return { op: "css", strings: [e.slice(1)], parts: [] };
  if (R.test(e) || /^[@~^]/.test(e)) return t(e);
  let n = e.split(/\{([^}]*)\}/);
  return {
    op: "css",
    strings: n.filter((e, t) => t % 2 == 0),
    parts: n.filter((e, t) => t % 2 == 1).map(t),
  };
}
function B(t, n, r) {
  let i = new Map(),
    a = (o) => {
      let s = i.get(o);
      if (s !== void 0) return s;
      let c = Object.hasOwn(t, o) ? t[o] : void 0,
        l = typeof c == "string" ? c : c?.[+!!r],
        u = l === void 0 ? (Object.hasOwn(n, o) ? n[o] : void 0) : L(z(l), a, (e) => e);
      if (u === void 0)
        throw e(
          Error(
            `The theme graph reads --cds-${o}, which is neither a theme input nor in the graph. Regenerate src/generated/theme with gen:tokens.`,
          ),
          [
            "The theme graph reads --cds-",
            ", which is neither a theme input nor in the graph. Regenerate src/generated/theme with gen:tokens.",
          ],
          "partial",
        );
      return (i.set(o, u), u);
    };
  return (e) => (Object.hasOwn(t, e) || Object.hasOwn(n, e) ? a(e) : void 0);
}
var V = { groups: o, stock: s },
  H = new WeakMap(),
  U;
function W(e, t) {
  let n = p(V, t),
    r = e?.inputs?.[t] ?? {};
  for (let i of Object.keys(n)) {
    let a = d(r, i);
    if (a !== void 0) {
      if (!_(a)) {
        te(a, `${i} (${t}) in the theme ${y(e?.id)}`);
      }
      n[i] = a;
    }
  }
  return n;
}
function ce(t) {
  let n = (e = w) => ({
    light: B(e, W(t, "light"), !1),
    dark: B(e, W(t, "dark"), !0),
  });
  if (t == null) return (U ??= n({ ...w, ...re }));
  if (typeof t != "object")
    throw e(
      Error(
        `The theme has to be a theme object, as defineTheme or parseTheme returns it, or null; got ${y(t)}.`,
      ),
      [
        "The theme has to be a theme object, as defineTheme or parseTheme returns it, or null; got ",
        ".",
      ],
      "partial",
    );
  let r = H.get(t);
  return (r === void 0 && ((r = n()), H.set(t, r)), r);
}
function le(e) {
  let t = ce(e),
    n = [...f(V, !0), ...Object.keys(w)],
    r = (e) => Object.freeze(Object.fromEntries(n.map((n) => [n, t[e](n) ?? ""])));
  return (t.table ??= Object.freeze({ light: r("light"), dark: r("dark") }));
}
function G(e) {
  let t = { ...w, ...E },
    n = B(t, W(e, "light"), !1),
    r = B(t, W(e, "dark"), !0);
  return (e, t) => (t === "dark" ? r : n)(e);
}
function ue(t) {
  let n = Object(t).inputs,
    r = (e) => typeof e == "object" && !!e;
  if (!r(t) || !r(n) || !r(Object(n).light) || !r(Object(n).dark))
    throw e(
      Error(
        `checkTheme takes the object defineTheme or parseTheme returns, with its light and dark inputs; got ${y(t)}.`,
      ),
      [
        "checkTheme takes the object defineTheme or parseTheme returns, with its light and dark inputs; got ",
        ".",
      ],
      "partial",
    );
  return se(T, G(t), G(null));
}
var K = (e) => typeof e == "object" && !!e && !Array.isArray(e),
  de = (e) => typeof e == "string" && e !== "" && e.length <= 64,
  fe = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/,
  pe = (e) => e.length <= 64 && fe.test(e);
function me(e, t, n, r, i = u) {
  let a = new Set([...t, ...Object.keys(r), ...i]),
    o = Object.prototype.toString.call(e) === "[object Object]" ? Object.keys(e) : [],
    s = (o.length > 1024 ? [] : o)
      .filter((e) => pe(e) && !a.has(e))
      .sort()
      .flatMap((t) => {
        let n = e[t];
        return _(n) ? [[t, n]] : [];
      })
      .slice(0, 512);
  return Object.fromEntries([
    ...t.map((t) => {
      let i = d(e, t, r);
      return [t, _(i) ? i : (n[t] ?? "")];
    }),
    ...s,
  ]);
}
function he(e) {
  try {
    return ge(e);
  } catch {
    return;
  }
}
function ge(e) {
  if (!K(e)) return;
  let { v: t, id: n, label: r, inputs: i, codeTheme: a } = e;
  if (t !== 1 || !g(n) || !de(r) || !K(i)) return;
  let o = (e) => me(K(i[e]) ? i[e] : {}, C(), ne(e), l),
    s = K(a)
      ? {
          ...(v(a.light) ? { light: a.light } : {}),
          ...(v(a.dark) ? { dark: a.dark } : {}),
        }
      : void 0;
  return Object.freeze({
    v: 1,
    id: n,
    label: r,
    inputs: Object.freeze({
      light: Object.freeze(o("light")),
      dark: Object.freeze(o("dark")),
    }),
    ...(s !== void 0 && Object.keys(s).length > 0 ? { codeTheme: Object.freeze(s) } : {}),
  });
}
var q = "mod-palette",
  J = "mod-palette-more-contrast",
  Y = !1;
function _e() {
  if (!Y) {
    Y = !0;
    n.warn(
      t.LOCAL_SESSION,
      "color palettes: a mod's theme was refused (not a theme, a version or label that parseTheme does not take, or text under 3:1 on its background), so the person's own colors show",
    );
  }
}
function ve(e) {
  let t = r(e) ? e : {},
    n = (e) => i.find((n) => n.value === t[e] && n.mode === e)?.value,
    [a, o] = [n("light"), n("dark")];
  return {
    ...(a === void 0 ? {} : { light: a }),
    ...(o === void 0 ? {} : { dark: o }),
  };
}
function ye(e) {
  try {
    return !ue(e).some((e) => e.target >= 4.5 && e.ratio < 3 && !e.token.startsWith("text-git-"));
  } catch {
    return !1;
  }
}
function X(e) {
  let t = r(e) ? e.inputs : void 0;
  return r(t) && !r(t.light) && !r(t.dark);
}
function be(e) {
  let t =
    r(e) && !X(e)
      ? he({
          v: e.v,
          id: e.contrast === "more" ? J : q,
          label: e.label,
          inputs: e.inputs,
          codeTheme: ve(e.codeTheme),
        })
      : void 0;
  return t !== void 0 && ye(t) ? t : null;
}
var Z = new Map();
function Q(e) {
  let t = JSON.stringify(e);
  return (Z.has(t) || (Z.size === 8 && Z.clear(), Z.set(t, be(e))), Z.get(t) ?? null);
}
function xe(e) {
  if (!r(e)) return null;
  let t = e.id === J ? "more" : void 0;
  return t !== void 0 || e.id === q ? Q({ ...e, contrast: t }) : null;
}
export {
  Q as parseModPalette,
  le as paletteTable,
  xe as restoreModPalette,
  _e as warnRefusedPalette,
};
