/*
 * Ported from Claude Desktop 7.37095.0 (ion-dist.asar c2719cf1b-BsXEVHH6.js, the engine's DOM
 * builder). Same elements, data attributes and inline styles, so desktopShadow.css applies as is.
 * Markdown, Code and Client become named slots the React host fills.
 */
import type {
  ModUiButtonNode,
  ModUiClientNode,
  ModUiCodeNode,
  ModUiImageNode,
  ModUiInputNode,
  ModUiMarkdownNode,
  ModUiNode,
  ModUiProgressNode,
  ModUiSelectNode,
  ModUiShaderProps,
  ModUiStyleProps,
  ModUiSvgNode,
  ModUiTaggedNode,
} from "@t3tools/contracts/modUi";
import DOMPurify from "dompurify";

import {
  boxHoverDecls,
  boxStyle,
  colorOf,
  flowOf,
  isAbsolute,
  isRow,
  type Sideways,
  sized,
  stretchesTall,
  stretchesWide,
  svgSize,
  textHoverDecls,
  textStyle,
} from "./styles";

export interface ElementAddress {
  readonly plugin: string;
  readonly handle: number;
  readonly key: string;
}

export interface EngineHandlers {
  readonly press: (address: ElementAddress & { readonly href?: string }) => void;
  readonly input: (
    address: ElementAddress & { readonly kind: "change" | "submit"; readonly value: string },
  ) => void;
  readonly select: (address: ElementAddress & { readonly value: string }) => void;
}

/** What the React host fills after a draw: light-DOM children that land in named slots. */
export type EngineLeaf =
  | { readonly slot: string; readonly node: ModUiMarkdownNode | ModUiCodeNode }
  | { readonly slot: string; readonly node: ModUiClientNode; readonly isSized: boolean };

export interface EngineDrawing {
  readonly root: Element | null;
  readonly hoverRules: ReadonlyArray<string>;
  readonly leaves: ReadonlyArray<EngineLeaf>;
  readonly shader: ModUiShaderProps | null;
  /** The first Svg: the still picture a Shader plays over. */
  readonly svg: ModUiSvgNode["props"] | null;
}

interface Marks {
  readonly hoverRules: Array<string>;
  readonly leaves: Array<EngineLeaf>;
  readonly next: { leaf: number; hover: number; box: number };
  shader: ModUiShaderProps | null;
  svg: ModUiSvgNode["props"] | null;
}

interface Context {
  readonly handlers: EngineHandlers;
  readonly marks: Marks;
  readonly hoverBox: string | null;
  readonly gridLines: ReadonlySet<ModUiNode> | undefined;
  readonly isInText: boolean;
  readonly isOnCells: boolean;
  readonly sideways: Sideways;
  readonly sizedParent: ModUiStyleProps | undefined;
  readonly wideParent: ModUiStyleProps | undefined;
}

const setStyle = (element: HTMLElement | SVGElement, style: string) => {
  if (style !== "") element.setAttribute("style", style);
};
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, style = "") => {
  const element = document.createElement(tag);
  setStyle(element, style);
  return element;
};

const MONO_TEXT = "font-family:var(--cds-font-mono);font-variant-ligatures:none";
const BOX_DRAWING = /[─-▟]/u;
const SPACED_COLUMNS = /\S( {2,})(?=\S)/gu;
const ASCII_RULE = /[-=_~]{3,}|[-=]{2,}>|<[-=]{2,}/u;

/** A line that reads as a grid or ASCII art, so it wants the mono face. */
function isGridLine(text: string): boolean {
  if (BOX_DRAWING.test(text) || ASCII_RULE.test(text)) return true;
  const runs = [...text.matchAll(SPACED_COLUMNS)].map((match) => match[1]?.length ?? 0);
  return runs.length >= 2 || runs.some((run) => run >= 3);
}
function plainText(node: ModUiTaggedNode): string | undefined {
  const children = node.children ?? [];
  return children.every((child) => typeof child === "string") ? children.join("") : undefined;
}
function unwrappedText(node: ModUiNode): string | undefined {
  if (typeof node === "string" || node.type !== "Text") return undefined;
  const wrap = node.props?.wrap;
  return wrap === undefined || wrap === "wrap" ? undefined : plainText(node);
}
/** In a column, a run of one-line Texts that holds a grid line all switch to mono together. */
function gridLinesOf(node: ModUiTaggedNode): ReadonlySet<ModUiNode> | undefined {
  const direction = node.props?.flexDirection;
  if (node.type !== "Box" || (direction !== "column" && direction !== "column-reverse")) {
    return undefined;
  }
  const lines = new Set<ModUiNode>();
  let run: Array<ModUiNode> = [];
  let hasGrid = false;
  const flush = () => {
    if (hasGrid) for (const line of run) lines.add(line);
    run = [];
    hasGrid = false;
  };
  for (const child of node.children ?? []) {
    if (typeof child === "string" && child.trim() === "") continue;
    const text = unwrappedText(child);
    if (text === undefined) flush();
    else {
      run.push(child);
      hasGrid ||= isGridLine(text);
    }
  }
  flush();
  return lines.size === 0 ? undefined : lines;
}
function isMultilineGrid(node: ModUiTaggedNode): boolean {
  const text = node.type === "Text" ? plainText(node) : undefined;
  return text !== undefined && text.includes("\n") && text.split("\n").some(isGridLine);
}
function shortWordRules(children: ReadonlyArray<ModUiNode>): string {
  const allText = children.every((child) => typeof child === "string");
  const joined = allText ? children.join("").trim() : "";
  if (allText && joined !== "" && joined.length <= 24 && !/\s/u.test(joined)) {
    return ";overflow-wrap:break-word;white-space:pre";
  }
  const shortWords = children.every(
    (child) =>
      typeof child !== "string" || child.split(/[\s­-]+/u).every((word) => word.length <= 24),
  );
  return shortWords ? ";overflow-wrap:break-word" : "";
}
const isScroller = (node: ModUiNode) =>
  typeof node !== "string" && node.type === "Box" && node.props?.overflowX === "scroll";
function holdsScroller(node: ModUiNode): boolean {
  return typeof node !== "string" && "children" in node
    ? (node.children ?? []).some((child) => isScroller(child) || holdsScroller(child))
    : false;
}

function addHoverRule(
  element: HTMLElement,
  declarations: ReadonlyArray<string>,
  context: Context,
  ownBox: string | undefined,
) {
  if (declarations.length === 0) return;
  const id = `h${context.marks.next.hover++}`;
  const self = `[data-hover-id="${id}"]`;
  const selector =
    ownBox !== undefined
      ? `${self}:hover`
      : context.hoverBox === null
        ? null
        : `[data-hover-box="${context.hoverBox}"]:hover ${self}`;
  if (selector === null) return;
  element.setAttribute("data-hover-id", id);
  context.marks.hoverRules.push(
    `${selector}{${declarations.map((rule) => `${rule} !important`).join(";")}}`,
  );
}

function drawTagged(node: ModUiTaggedNode, context: Context, inText: boolean): HTMLElement {
  const children = node.children ?? [];
  const isBox = node.type === "Box";
  const base = node.props ?? {};
  const isOnCells = isBox && (context.isOnCells || base.mono === true);
  const props = isOnCells ? { ...base, mono: true } : base;
  const sideways = context.sideways;
  const anchors =
    isBox &&
    children.some(
      (child) => typeof child !== "string" && child.type === "Box" && isAbsolute(child.props ?? {}),
    );
  const style = isBox
    ? boxStyle(props, colorOf, anchors, sideways, context.isOnCells)
    : textStyle(props, colorOf, context.isInText, sideways === "full-width", false);
  const fullWidthText = !isBox && sideways === "full-width";
  const wordRules =
    !isBox &&
    (props.wrap === undefined || props.wrap === "wrap") &&
    props.maxLines === undefined &&
    !fullWidthText
      ? shortWordRules(children)
      : "";
  const mono =
    context.gridLines?.has(node) === true || isMultilineGrid(node) || fullWidthText
      ? `;${MONO_TEXT}`
      : "";
  const narrow =
    isBox && sideways === undefined && !isScroller(node) && holdsScroller(node)
      ? `${props.minWidth === undefined ? ";min-width:0" : ""};max-width:100%`
      : "";
  const element = make(isBox ? "div" : "span", `${style}${wordRules}${mono}${narrow}`);
  const ownBox =
    isBox && typeof props.key === "string" && props.key !== ""
      ? `b${context.marks.next.box++}`
      : undefined;
  if (ownBox !== undefined) element.setAttribute("data-hover-box", ownBox);
  if (sideways === undefined && isScroller(node)) element.setAttribute("data-engine-scroller", "");
  if (isBox && !isOnCells && isRow(props)) element.setAttribute("data-engine-row", "");
  if (node.hover !== undefined) {
    addHoverRule(
      element,
      isBox
        ? boxHoverDecls(props, node.hover, colorOf)
        : textHoverDecls(props, node.hover, colorOf),
      context,
      ownBox,
    );
  }
  const inner: Context = {
    ...context,
    hoverBox: ownBox ?? context.hoverBox,
    gridLines: gridLinesOf(node),
    isInText: context.isInText || node.type === "Text",
    sizedParent: isBox && stretchesTall(props, context.sizedParent) ? props : undefined,
    wideParent:
      isBox && sideways === undefined && stretchesWide(props, context.wideParent)
        ? props
        : undefined,
    sideways: isBox ? flowOf(props, sideways) : sideways,
    isOnCells: context.isOnCells || isOnCells,
  };
  element.appendChild(drawAll(children, inner, inText));
  return element;
}

function drawButton(node: ModUiButtonNode, context: Context): HTMLButtonElement {
  const { plain, dimColor, autoFocus, action, label, variant, role } = node.props;
  const button = make("button");
  const hotkey =
    node.props.hotkey !== undefined && /^[0-9a-z]$/.test(node.props.hotkey)
      ? node.props.hotkey
      : undefined;
  button.setAttribute("type", "button");
  button.setAttribute("data-press-key", node.props.key);
  button.setAttribute("data-press-plugin", node.press.plugin);
  button.setAttribute("data-press-handle", String(node.press.handle));
  if (hotkey !== undefined) {
    button.setAttribute("data-press-hotkey", hotkey);
    button.setAttribute("aria-keyshortcuts", hotkey);
  }
  if (action !== undefined) button.setAttribute("data-press-action", action);
  if (dimColor === true) button.setAttribute("data-press-dim", "");
  if (autoFocus === true) button.setAttribute("data-engine-autofocus", "");
  if (role === "dismiss") button.setAttribute("data-press-role", "dismiss");
  if (plain === true) button.setAttribute("data-press-plain", "");
  else if (variant === "primary") button.setAttribute("data-press-variant", "primary");
  const text = make("span");
  text.setAttribute("data-press-label", "");
  text.textContent = node.split === undefined ? label : node.split.label;
  button.appendChild(text);
  if (node.split !== undefined) {
    const detail = make("span", "color:var(--engine-dim-ink,var(--cds-text-secondary))");
    detail.textContent = node.split.detail;
    button.appendChild(detail);
  }
  if (hotkey !== undefined) {
    const cue = make("span");
    cue.setAttribute("data-press-cue", "");
    cue.setAttribute("aria-hidden", "true");
    cue.textContent = hotkey;
    if (plain === true) button.prepend(cue);
    else button.appendChild(cue);
  }
  button.addEventListener("click", () =>
    context.handlers.press({
      plugin: node.press.plugin,
      handle: node.press.handle,
      key: node.props.key,
    }),
  );
  if (node.hover !== undefined) {
    addHoverRule(
      button,
      textHoverDecls({ dimColor: dimColor === true }, node.hover, colorOf),
      context,
      undefined,
    );
  }
  return button;
}

const FIELD_ROW =
  "display:inline-flex;align-items:center;gap:var(--cds-gap-xs);min-width:0;max-width:100%";
const FIELD_COLUMN = `${FIELD_ROW};align-items:flex-start`;

function caption(text: string): HTMLSpanElement {
  const span = make("span");
  span.setAttribute("data-engine-caption", "");
  span.setAttribute("aria-hidden", "true");
  span.textContent = text;
  return span;
}

/** IME-safe: a composition reports once, when it ends. */
function reportChanges(
  field: HTMLInputElement | HTMLTextAreaElement,
  report: (value: string) => void,
) {
  let composed: string | undefined;
  const finish = () => {
    if (!field.hasAttribute("data-held-composing")) return;
    field.removeAttribute("data-held-composing");
    composed = field.value;
    report(composed);
  };
  field.addEventListener("compositionstart", () => field.setAttribute("data-held-composing", ""));
  field.addEventListener("compositionend", finish);
  field.addEventListener("blur", finish);
  field.addEventListener("input", () => {
    const repeated = field.value === composed;
    composed = undefined;
    if (!field.hasAttribute("data-held-composing") && !repeated) report(field.value);
  });
}

function drawInput(node: ModUiInputNode, context: Context): HTMLFormElement {
  const { key, label, placeholder, value, submitLabel, autoFocus } = node.props;
  const lines = node.props.rows ?? 1;
  const isLines = lines > 1;
  const layout = isLines ? FIELD_COLUMN : FIELD_ROW;
  const form = make("form", `${layout};margin:0`);
  form.setAttribute("data-held-key", key);
  form.setAttribute("data-held-owner", node.press.plugin);
  form.setAttribute("data-engine-input", isLines ? "lines" : "");
  const report = (kind: "change" | "submit", text: string) =>
    context.handlers.input({
      plugin: node.press.plugin,
      handle: node.press.handle,
      key,
      kind,
      value: text,
    });
  let field: HTMLInputElement | HTMLTextAreaElement;
  if (isLines) {
    const area = make("textarea", "resize:none");
    area.rows = lines;
    area.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.shiftKey || event.altKey || event.isComposing) return;
      if (event.ctrlKey || event.metaKey || submitLabel === undefined) {
        event.preventDefault();
        if (!event.repeat) form.requestSubmit();
      }
    });
    field = area;
  } else {
    const input = make("input");
    input.setAttribute("type", "text");
    field = input;
  }
  field.setAttribute("data-held-field", key);
  field.setAttribute("aria-label", label ?? (placeholder?.trim() || key));
  field.setAttribute("autocomplete", "off");
  field.setAttribute("spellcheck", "false");
  field.maxLength = 16_384;
  if (placeholder !== undefined) field.setAttribute("placeholder", placeholder);
  if (value !== undefined) {
    field.value = value;
    field.setAttribute("data-held-controlled", "");
    field.setAttribute("data-held-drawn", value);
  }
  if (autoFocus === true) field.setAttribute("data-engine-autofocus", "");
  reportChanges(field, (text) => report("change", text));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    report("submit", field.value);
  });
  if (label === undefined) form.appendChild(field);
  else {
    const wrapper = make("label", layout);
    wrapper.append(caption(label), field);
    form.appendChild(wrapper);
  }
  if (submitLabel !== undefined) {
    const submit = make("button");
    submit.setAttribute("type", "submit");
    submit.textContent = submitLabel;
    form.appendChild(submit);
  }
  return form;
}

const CARET =
  '<svg data-select-caret viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>';
const CHECK =
  '<svg data-select-check viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M3 8.5l3.5 3.5L13 4.5"/></svg>';

function drawSelect(node: ModUiSelectNode, context: Context): HTMLElement {
  const { key, label, options, value } = node.props;
  const field = make("span", FIELD_ROW);
  field.setAttribute("data-engine-select-field", "");
  field.setAttribute("data-held-key", key);
  field.setAttribute("data-held-owner", node.press.plugin);
  const button = make("button");
  button.setAttribute("type", "button");
  button.setAttribute("data-engine-select", "");
  button.setAttribute("aria-haspopup", "listbox");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-label", label ?? key);
  if (node.props.autoFocus === true) button.setAttribute("data-engine-autofocus", "");
  const shown = make("span");
  shown.setAttribute("data-select-value", "");
  shown.textContent = options.find((option) => option.value === value)?.label ?? value ?? "";
  button.appendChild(shown);
  button.insertAdjacentHTML("beforeend", CARET);
  const list = make("div");
  list.setAttribute("data-engine-select-list", "");
  list.setAttribute("role", "listbox");
  list.setAttribute("popover", "manual");
  list.hidden = true;
  const close = () => {
    list.hidden = true;
    if (list.matches(":popover-open")) list.hidePopover();
    button.setAttribute("aria-expanded", "false");
  };
  for (const option of options) {
    const row = make("div");
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", String(option.value === value));
    const text = make("span");
    text.setAttribute("data-select-label", "");
    text.textContent = option.label ?? option.value;
    row.appendChild(text);
    row.insertAdjacentHTML("beforeend", CHECK);
    row.addEventListener("pointerenter", () => row.setAttribute("data-active", ""));
    row.addEventListener("pointerleave", () => row.removeAttribute("data-active"));
    row.addEventListener("click", () => {
      close();
      shown.textContent = option.label ?? option.value;
      context.handlers.select({
        plugin: node.press.plugin,
        handle: node.press.handle,
        key,
        value: option.value,
      });
    });
    list.appendChild(row);
  }
  button.addEventListener("click", () => {
    if (!list.hidden) return close();
    const rect = button.getBoundingClientRect();
    list.hidden = false;
    list.style.left = `${rect.left}px`;
    list.style.top = `${rect.bottom + 4}px`;
    list.showPopover();
    button.setAttribute("aria-expanded", "true");
  });
  button.addEventListener("blur", (event) => {
    if (!(event.relatedTarget instanceof Node) || !list.contains(event.relatedTarget)) {
      setTimeout(close, 150);
    }
  });
  if (label === undefined) {
    field.append(button, list);
    return field;
  }
  const wrapper = make("label", FIELD_ROW);
  wrapper.setAttribute("data-engine-select-label", "");
  wrapper.append(caption(label), field);
  field.append(button, list);
  return wrapper;
}

/** http(s) without credentials; anything else draws as plain text. */
function safeHref(href: string): string | null {
  if (!URL.canParse(href)) return null;
  const url = new URL(href);
  const isWeb =
    url.protocol === "https:" ||
    (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  return isWeb && url.username === "" && url.password === "" ? url.href : null;
}

function drawLink(node: Extract<ModUiNode, { type: "Link" }>, context: Context): HTMLElement {
  const href = safeHref(node.props.href);
  const element = make(href === null ? "span" : "a");
  if (href !== null) {
    element.setAttribute("href", href);
    element.setAttribute("target", "_blank");
    element.setAttribute("rel", "noopener noreferrer");
    element.setAttribute("data-engine-link", "");
  }
  const children = node.children ?? [];
  if (children.length === 0) {
    element.textContent = node.props.label ?? node.props.href;
    return element;
  }
  for (const child of children) {
    if (typeof child === "string") element.appendChild(document.createTextNode(child));
    else if (child.type === "Text") element.appendChild(drawTagged(child, context, true));
  }
  return element;
}

function drawLeaf(node: ModUiMarkdownNode | ModUiCodeNode, context: Context): HTMLElement {
  const slot = `leaf-${context.marks.next.leaf++}`;
  context.marks.leaves.push({ slot, node });
  const holder = make("div");
  holder.setAttribute("data-engine-leaf", node.type === "Code" ? "code" : "markdown");
  if (node.type === "Markdown" && node.props.dimColor === true) setStyle(holder, "opacity:.6");
  const slotElement = make("slot");
  slotElement.setAttribute("name", slot);
  if (context.isOnCells) setStyle(slotElement, "white-space-collapse:collapse");
  const fallback = make(node.type === "Code" ? "pre" : "div");
  fallback.setAttribute("data-engine-leaf-fallback", "");
  fallback.textContent = node.type === "Code" ? node.props.source : node.props.text;
  slotElement.appendChild(fallback);
  holder.appendChild(slotElement);
  return holder;
}

const SVG_ANIMATION_TAGS = ["animate", "set", "use"];
const SVG_FORBIDDEN_TAGS = ["script", "foreignObject", "image", "a", "iframe"];
function keepsSvgAttribute(name: string, value: string): boolean {
  if (name.startsWith("on")) return false;
  if (name === "href" || name === "xlink:href") return value.trim().startsWith("#");
  if (name !== "attributename") return true;
  const target = value.trim().toLowerCase().split(":").at(-1) ?? "";
  return target !== "" && target !== "href" && !target.startsWith("on");
}
/** The interactive Svg's markup after Desktop's scrub, or null when no svg root is left. */
function scrubSvg(source: string): string | null {
  if (source.length > 131_072) return null;
  const purifier = DOMPurify(window);
  purifier.addHook("uponSanitizeAttribute", (_node, data) => {
    if (!keepsSvgAttribute(data.attrName, data.attrValue)) data.keepAttr = false;
  });
  const fragment = purifier.sanitize(source, {
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_TAGS: SVG_ANIMATION_TAGS,
    ADD_ATTR: ["from", "to", "calcMode"],
    FORBID_TAGS: SVG_FORBIDDEN_TAGS,
    ALLOW_DATA_ATTR: false,
    ALLOW_UNKNOWN_PROTOCOLS: false,
    FORCE_BODY: true,
    RETURN_DOM_FRAGMENT: true,
  });
  const nodes = [...fragment.childNodes].filter(
    (child) => child.nodeType !== Node.TEXT_NODE || child.textContent?.trim(),
  );
  const [root] = nodes;
  return nodes.length === 1 &&
    root instanceof Element &&
    root.namespaceURI === "http://www.w3.org/2000/svg" &&
    root.localName === "svg"
    ? root.outerHTML
    : null;
}
const SVG_FRAME_HEAD =
  `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; font-src 'none'; script-src 'none'; form-action 'none'">` +
  "<style>:root{color-scheme:light dark}html,body{margin:0;height:100%;background:transparent;overflow:hidden}body>svg{display:block;width:100%;height:100%}</style>";

function drawSvg(node: ModUiSvgNode): HTMLElement {
  const { source, alt, width, height, isInteractive } = node.props;
  const shownWidth = svgSize(width);
  const shownHeight = svgSize(height);
  const style = [
    "display:block",
    "max-width:100%",
    "border:0",
    ...(shownWidth === undefined ? [] : [`width:${shownWidth}`]),
    ...(shownHeight === undefined ? [] : [`height:${shownHeight}`]),
  ].join(";");
  if (isInteractive !== true) {
    const image = make("img", style);
    image.setAttribute("src", `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`);
    image.setAttribute("alt", alt);
    image.setAttribute("draggable", "false");
    return image;
  }
  const scrubbed = scrubSvg(source);
  if (scrubbed === null) {
    const words = make("span", style);
    words.setAttribute("role", "img");
    words.setAttribute("aria-label", alt);
    words.textContent = alt;
    return words;
  }
  const frame = make("iframe", style);
  frame.setAttribute("sandbox", "");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.setAttribute("loading", "lazy");
  frame.setAttribute("title", alt);
  frame.setAttribute("aria-label", alt);
  frame.setAttribute("srcdoc", SVG_FRAME_HEAD + scrubbed);
  return frame;
}

function drawClient(node: ModUiClientNode, context: Context): HTMLElement {
  const { width, height, flexGrow } = node.props;
  const props: ModUiStyleProps = {
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
    ...(flexGrow === undefined ? {} : { flexGrow }),
  };
  const tall = sized(props, "height", "lh");
  const isSized = tall !== undefined || (flexGrow ?? 0) > 0;
  const holder = make(
    "div",
    [
      "display:flex",
      "flex-direction:column",
      "flex-shrink:0",
      "overflow:hidden",
      "max-width:100%",
      ...[
        ["width", sized(props, "width", "ch")],
        ["height", tall],
        ["flex-grow", flexGrow === undefined ? undefined : String(flexGrow)],
      ]
        .filter((entry): entry is [string, string] => entry[1] !== undefined)
        .map(([name, value]) => `${name}:${value}`),
    ].join(";"),
  );
  holder.setAttribute("data-client-key", node.props.key);
  holder.setAttribute("data-client-plugin", node.owner.plugin);
  const slot = `client-${node.owner.plugin}-${node.props.key}`;
  const slotElement = make("slot");
  slotElement.setAttribute("name", slot);
  const fills = isSized && stretchesTall(props, context.sizedParent);
  if (fills) setStyle(slotElement, "display:grid;flex:1 1 0px;min-height:1lh");
  holder.appendChild(slotElement);
  context.marks.leaves.push({
    slot,
    node,
    isSized: fills && stretchesWide(props, context.wideParent),
  });
  return holder;
}

function drawProgress(node: ModUiProgressNode): HTMLElement {
  const { label, value, max, valueText, color } = node.props;
  const end = max === undefined ? 1 : max;
  const fraction =
    value === undefined || !Number.isFinite(value) || !Number.isFinite(end) || end <= 0
      ? undefined
      : Math.min(1, Math.max(0, value / end));
  const holder = make(
    "div",
    "display:flex;flex-direction:column;gap:var(--cds-gap-xs);min-width:0;flex-grow:1",
  );
  holder.setAttribute("data-engine-progress", "");
  const head = make(
    "div",
    "display:flex;justify-content:space-between;gap:var(--cds-gap-sm);font-size:var(--cds-font-size-footnote);line-height:var(--cds-leading-footnote)",
  );
  const name = make(
    "span",
    "min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap",
  );
  name.textContent = label;
  const figure = make("span", "color:var(--cds-text-secondary);font-variant-numeric:tabular-nums");
  figure.textContent =
    valueText ?? (fraction === undefined ? "" : `${Math.round(fraction * 100)}%`);
  head.append(name, figure);
  const track = make(
    "div",
    "position:relative;height:6px;border-radius:999px;overflow:hidden;background:var(--cds-fill-secondary)",
  );
  track.setAttribute("role", "progressbar");
  track.setAttribute("aria-label", label);
  if (fraction !== undefined) {
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", "100");
    track.setAttribute("aria-valuenow", String(Math.round(fraction * 100)));
  }
  if (valueText !== undefined) track.setAttribute("aria-valuetext", valueText);
  const fill = make(
    "div",
    `position:absolute;inset-block:0;left:0;border-radius:inherit;background:${color === undefined ? "var(--cds-fill-accent)" : colorOf(color)};width:${fraction === undefined ? "35%" : `${fraction * 100}%`}`,
  );
  if (fraction === undefined) fill.setAttribute("data-engine-progress-running", "");
  track.appendChild(fill);
  holder.append(head, track);
  return holder;
}

function rgbaToDataUrl(rgba: string, width: number, height: number): string | null {
  const bytes = Uint8ClampedArray.from(atob(rgba), (char) => char.charCodeAt(0));
  if (width <= 0 || height <= 0 || bytes.length !== width * height * 4) return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context === null) return null;
  context.putImageData(new ImageData(bytes, width, height), 0, 0);
  return canvas.toDataURL("image/png");
}

function drawImage(node: ModUiImageNode): HTMLElement {
  const { source, columns, rows, alt } = node.props;
  const box = `display:flex;align-items:center;justify-content:center;flex-shrink:0;width:${columns}ch;height:calc(${rows} * var(--engine-row-unit,.5lh))`;
  const url =
    source.png !== undefined
      ? `data:image/png;base64,${source.png}`
      : source.rgba !== undefined && source.width !== undefined && source.height !== undefined
        ? rgbaToDataUrl(source.rgba, source.width, source.height)
        : null;
  if (url === null) {
    const words = make("span", `${box};color:var(--engine-dim-ink,var(--cds-text-secondary))`);
    words.setAttribute("role", "img");
    words.setAttribute("aria-label", alt);
    words.textContent = alt;
    return words;
  }
  const holder = make("div", box);
  const image = make("img", "max-width:100%;max-height:100%;object-fit:contain");
  image.setAttribute("src", url);
  image.setAttribute("alt", alt);
  image.setAttribute("draggable", "false");
  holder.appendChild(image);
  return holder;
}

function drawEngineSlot(ref: number): HTMLSlotElement {
  const slot = make("slot");
  slot.setAttribute("name", `engine-${ref}`);
  slot.setAttribute("data-engine-ref", String(ref));
  return slot;
}

function drawNode(node: ModUiNode, context: Context, inText: boolean): Node | null {
  if (typeof node === "string") return document.createTextNode(node);
  if (inText && node.type !== "Text") return null;
  switch (node.type) {
    case "Box":
    case "Text":
      return drawTagged(node, context, inText);
    case "engine":
      return drawEngineSlot(node.ref);
    case "Button":
      return drawButton(node, context);
    case "Input":
      return drawInput(node, context);
    case "Select":
      return drawSelect(node, context);
    case "Link":
      return drawLink(node, context);
    case "Code":
    case "Markdown":
      return drawLeaf(node, context);
    case "Svg":
      context.marks.svg ??= node.props;
      return drawSvg(node);
    case "Client":
      return drawClient(node, context);
    case "Progress":
      return drawProgress(node);
    case "Image":
      return drawImage(node);
    case "fragment":
      if (node.shader !== undefined && context.marks.shader === null)
        context.marks.shader = node.shader;
      return drawAll(node.children ?? [], context, inText);
  }
}

function drawAll(
  nodes: ReadonlyArray<ModUiNode>,
  context: Context,
  inText: boolean,
): DocumentFragment {
  const fragment = document.createDocumentFragment();
  for (const node of nodes) {
    const drawn = drawNode(node, context, inText);
    if (drawn !== null) fragment.appendChild(drawn);
  }
  return fragment;
}

export function drawTree(
  tree: ModUiNode,
  handlers: EngineHandlers,
  options: { readonly isWide?: boolean } = {},
): EngineDrawing {
  const marks: Marks = {
    hoverRules: [],
    leaves: [],
    next: { leaf: 0, hover: 0, box: 0 },
    shader: null,
    svg: null,
  };
  const drawn = drawNode(
    tree,
    {
      handlers,
      marks,
      hoverBox: null,
      isInText: false,
      isOnCells: false,
      sideways: undefined,
      gridLines: undefined,
      sizedParent: undefined,
      wideParent: options.isWide === true ? { flexDirection: "column" } : undefined,
    },
    false,
  );
  let root: Element | null = null;
  if (drawn instanceof Element) root = drawn;
  else if (drawn !== null && drawn.childNodes.length > 0) {
    const wrapper = make("div", "display:contents");
    wrapper.setAttribute("data-engine-fragment", "");
    wrapper.appendChild(drawn);
    root = wrapper;
  }
  return {
    root,
    hoverRules: marks.hoverRules,
    leaves: marks.leaves,
    shader: marks.shader,
    svg: marks.svg,
  };
}
