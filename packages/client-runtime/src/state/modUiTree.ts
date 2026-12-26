/*
 * Ported from Claude Desktop 7.37095.0 (ion-dist.asar c2719cf1b-BsXEVHH6.js and
 * c95e4d2cf-BIj2DkPt.js). What every client reads from a mod's tree, whatever draws it: whether
 * it shows anything, how a one-line site reshapes it, which rows it adds to a menu, and which
 * answers say a mod hooks a component.
 */
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ModUiNode, ModUiRenderAnswer, ModUiSiteAddress } from "@t3tools/contracts/modUi";

import { scopedThreadKey } from "../environment/scoped.ts";

import type { ModUiThreadView } from "./modUi.ts";
import type { ThreadPendingUserInput } from "./threadRequests.ts";

type Flat = ReadonlyArray<ModUiNode>;
const squash = (text: string) => text.replace(/\s+/g, " ");
const firstLine = (text: string) =>
  squash(
    text
      .split("\n")
      .map((line) => line.replace(/^#+\s*/, "").trim())
      .find((line) => line !== "") ?? "",
  );
const MARKDOWN_LEAD = /^(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+|\[[ xX]\]\s+)+/;
const MARKDOWN_RULE = /^(?:[-*_=]{3,}|`{3,}.*|~{3,}.*)$/;
const plainMarkdown = (text: string) =>
  text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
    .replace(/<((?:https?|mailto):[^>\s]+)>/g, "$1")
    .replace(/<\/?[A-Za-z][^>]*>/g, "")
    .replace(/(`+)([^`]+)\1/g, "$2")
    .replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
    .replace(/\*([^*\s][^*]*)\*/g, "$1")
    .replace(/(^|[^\w])_([^_\s][^_]*)_(?=[^\w]|$)/g, "$1$2")
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, "$1");
const markdownLine = (text: string) => {
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "" || MARKDOWN_RULE.test(line)) continue;
    const plain = plainMarkdown(line.replace(MARKDOWN_LEAD, "")).replace(/\s+/g, " ").trim();
    if (plain !== "") return plain;
  }
  return "";
};
/** A node's words on one line, as the chip shows a tree it cannot lay out. */
const wordsOf = (node: ModUiNode): string => {
  if (typeof node === "string") return node;
  switch (node.type) {
    case "Svg":
    case "Client":
    case "engine":
    case "Input":
    case "Select":
      return "";
    case "Markdown":
      return markdownLine(node.props.text);
    case "Box":
    case "Text":
    case "Link":
    case "fragment": {
      if (node.type === "Link" && (node.children === undefined || node.children.length === 0))
        return node.props.label === undefined ? "" : firstLine(node.props.label);
      const parts = (node.children ?? []).map(wordsOf);
      return node.type === "Text" || node.type === "Link"
        ? parts.join("")
        : parts
            .map((part) => part.trim())
            .filter((part) => part !== "")
            .join("\n");
    }
    case "Button":
      return firstLine(node.props.label);
    case "Code":
      return firstLine(node.props.source);
    case "Progress":
      return firstLine(node.props.label);
    case "Image":
      return "";
  }
};
const lineOf = (node: ModUiNode) => squash(wordsOf(node));
/** Joins non-empty runs with a space between them. */
const spaced = (runs: ReadonlyArray<Flat>): Flat => {
  const joined: Array<ModUiNode> = [];
  for (const run of runs) {
    if (run.length === 0) continue;
    if (joined.length > 0) joined.push(" ");
    joined.push(...run);
  }
  return joined;
};
const buttonsOf = (node: ModUiNode): Flat => {
  if (typeof node === "string") return [];
  if (node.type === "Button") return [node];
  return node.type === "Box" || node.type === "Text"
    ? (node.children ?? []).flatMap(buttonsOf)
    : [];
};
const textOf = (node: ModUiNode): Flat => {
  if (typeof node === "string") {
    const line = lineOf(node);
    return line === "" ? [] : [line];
  }
  if (node.type === "Button") return [];
  if (node.type === "Text")
    return [
      {
        type: "Text",
        ...(node.props === undefined ? {} : { props: node.props }),
        children: (node.children ?? []).flatMap(textOf),
      },
    ];
  if (node.type === "Box") return spaced((node.children ?? []).map(textOf));
  const line = lineOf(node);
  return line === "" ? [] : [line];
};
/** Desktop's SessionMode chip: the mod's buttons first, then the rest of its tree as one line. */
export const sessionModeShape = (tree: ModUiNode): ModUiNode => ({
  type: "Box",
  children: spaced([...buttonsOf(tree).map((button) => [button]), textOf(tree)]),
});

/**
 * Desktop's agent row drawing (c95e4d2cf `Ka`): the engine slot becomes the row's words, a
 * Button drops out and a Link draws as plain text, all on the row's one line.
 */
const agentRowWords = (node: ModUiNode, words: string): ModUiNode => {
  if (typeof node === "string") return node;
  if (node.type === "engine") return words;
  if (node.type === "Button") return "";
  if (
    (node.type !== "Box" &&
      node.type !== "Text" &&
      node.type !== "Link" &&
      node.type !== "fragment") ||
    node.children === undefined ||
    node.children.length === 0
  )
    return node;
  const children = node.children.map((child) => agentRowWords(child, words));
  return node.type === "Link" ? { type: "Text", children } : { ...node, children };
};
export const agentRowShape =
  (words: string) =>
  (tree: ModUiNode): ModUiNode => ({ type: "Text", children: [agentRowWords(tree, words)] });
/** Whether the mod's row says anything beyond the engine's words (Desktop's `isDrawn`). */
export const agentRowIsDrawn = (tree: ModUiNode): boolean =>
  wordsOf(agentRowWords(tree, "")).trim() !== "";

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, "g");
const isPrintable = (char: string) => {
  const code = char.charCodeAt(0);
  return code >= 32 && code !== 127;
};
/** The label a mod gave an agent row, as plain text: no ANSI codes or controls. */
export const agentRowLabel = (answer: ModUiRenderAnswer): string | undefined => {
  const label = answer.props.label;
  if (typeof label !== "string") return undefined;
  const plain = Array.from(label.replace(ANSI, "")).filter(isPrintable).join("").trim();
  return plain === "" ? undefined : plain.slice(0, 512);
};

const hasWords = (node: ModUiNode): boolean =>
  typeof node === "string"
    ? node.trim() !== ""
    : node.type === "Text" && (node.children ?? []).some(hasWords);
/** Desktop's `Io`: whether a tree draws anything a person sees, so its site shows. */
export const isDrawable = (node: ModUiNode): boolean => {
  if (typeof node === "string") return node.trim() !== "";
  switch (node.type) {
    case "Button":
    case "Input":
    case "Select":
    case "Svg":
    case "Client":
    case "Code":
      return true;
    case "Markdown":
      return node.props.text.trim() !== "";
    case "engine":
      return false;
    case "Link":
      return node.children === undefined || node.children.length === 0
        ? (node.props.label ?? node.props.href).trim() !== ""
        : node.children.some(hasWords);
    case "fragment":
      return (node.children ?? []).some(isDrawable);
    case "Box":
    case "Text": {
      const props = node.props ?? {};
      const isPainted =
        typeof props.backgroundColor === "string" ||
        (node.type === "Box"
          ? typeof props.borderStyle === "string" && props.borderStyle !== ""
          : props.inverse === true);
      return isPainted || (node.children ?? []).some(isDrawable);
    }
    case "Progress":
    case "Image":
      return true;
  }
};

const FLOAT_PROPS = new Set(["position", "top", "bottom", "left", "right", "anchor"]);
/** A float (an absolute Box) drawn in its cell's flow, as Desktop anchors it to the cell. */
const unfloat = (node: ModUiNode): ModUiNode => {
  if (typeof node === "string" || (node.type !== "Box" && node.type !== "Text")) return node;
  const props =
    node.type === "Box" && node.props !== undefined
      ? Object.fromEntries(Object.entries(node.props).filter(([key]) => !FLOAT_PROPS.has(key)))
      : node.props;
  return {
    ...node,
    ...(props === undefined ? {} : { props }),
    ...(node.children === undefined ? {} : { children: node.children.map(unfloat) }),
  };
};
/**
 * Desktop's BesidePrompt cells (c95e4d2cf `Cc`): each Box child of the tree is a cell, laid
 * left to right along the gutter's foot, its floats drawn above it.
 */
export const besidePromptShape = (tree: ModUiNode): ModUiNode => ({
  type: "Box",
  props: { flexDirection: "row", alignItems: "flex-end", columnGap: 1, height: "100%" },
  children:
    typeof tree !== "string" && tree.type === "Box"
      ? (tree.children ?? []).flatMap((cell) =>
          typeof cell !== "string" && cell.type === "Box" ? [unfloat(cell)] : [],
        )
      : [],
});

/** A tree that is only the engine's slot keeps the stock row, with the mod's props. */
export const isLoneEngine = (tree: ModUiNode): boolean =>
  typeof tree !== "string" &&
  (tree.type === "engine" ||
    (tree.type === "fragment" &&
      tree.shader === undefined &&
      tree.children?.length === 1 &&
      tree.children[0] !== undefined &&
      isLoneEngine(tree.children[0])));

/** Whether the tree holds one of the engine's slots anywhere (Desktop's `Qn`). */
export const hasEngine = (tree: ModUiNode): boolean =>
  typeof tree !== "string" &&
  (tree.type === "engine" ||
    ((tree.type === "Box" || tree.type === "Text" || tree.type === "fragment") &&
      (tree.children ?? []).some(hasEngine)));

/**
 * Where the stock UI goes beside a mod's tree (Desktop's `withEngineMessageRow` options): in the
 * tree's engine slots; alone when the tree has no ink (`inkOnly`); after the tree, which must
 * hold an engine slot or is refused (`keepsPlace`); or alone always, taking only the mod's props
 * (`onlyRewrites`).
 */
export type ModStockPlacement = "slot" | "inkOnly" | "keepsPlace" | "onlyRewrites";

/** How an override site shows the stock UI beside the mod's answer. */
export function modStockLayout(
  answer: ModUiRenderAnswer | null,
  placement: ModStockPlacement,
): { readonly keepsStock: boolean; readonly stockBeside: boolean; readonly isRefused: boolean } {
  // keepsPlace refuses a tree with no engine slot: the stock UI draws as sent.
  const isRefused =
    answer !== null && answer.hooked && placement === "keepsPlace" && !hasEngine(answer.tree);
  const keepsStock =
    answer === null ||
    !answer.hooked ||
    placement === "onlyRewrites" ||
    isRefused ||
    isLoneEngine(answer.tree) ||
    (placement === "inkOnly" && hasEngine(answer.tree) && !isDrawable(answer.tree));
  return { keepsStock, stockBeside: !keepsStock && placement === "keepsPlace", isRefused };
}

type MenuAct =
  | { readonly press: { readonly plugin: string; readonly handle: number; readonly key: string } }
  | { readonly href: string };
export interface ModMenuPluginRow {
  readonly label: string;
  readonly detail?: string;
  readonly act: MenuAct;
}

const allWordsOf = (node: ModUiNode): string => {
  if (typeof node === "string") return node;
  return "children" in node && node.children !== undefined
    ? node.children.map(allWordsOf).join("")
    : "";
};
/** http(s) without credentials; anything else is not a link a mod may open. */
export const safeModHref = (href: string): string | null => {
  if (!URL.canParse(href)) return null;
  const url = new URL(href);
  return (url.protocol === "https:" || url.protocol === "http:") &&
    url.username === "" &&
    url.password === ""
    ? url.href
    : null;
};
/** The rows a mod's tree adds: each Button and Link in it (Desktop's `zo`, `Bo`). */
export function modMenuPluginRows(node: ModUiNode): ReadonlyArray<ModMenuPluginRow> {
  if (typeof node === "string") return [];
  if (node.type === "Button")
    return [
      {
        label: node.split === undefined ? node.props.label : node.split.label,
        ...(node.split === undefined ? {} : { detail: node.split.detail }),
        act: {
          press: { plugin: node.press.plugin, handle: node.press.handle, key: node.props.key },
        },
      },
    ];
  if (node.type === "Link") {
    const href = safeModHref(node.props.href);
    if (href === null) return [];
    const label = allWordsOf(node).trim();
    return [{ label: label === "" ? href : label, act: { href } }];
  }
  return "children" in node && node.children !== undefined
    ? node.children.flatMap(modMenuPluginRows)
    : [];
}

/** Desktop trusts a `hooked:false` answer for a minute before it asks that component again. */
const UNHOOKED_FOR_MS = 60_000;

/**
 * Whether a mod hooks each render site, learnt from the answers (Desktop's `hookedFor`):
 * `false` skips asking for a minute, `true` holds a row back until its answer lands.
 */
export interface ModHookedStore {
  /** What the answers since invalidation `seq` said; an invalidation forgets the rest. */
  readonly hookedFor: (component: string, seq: number) => boolean | undefined;
  readonly note: (component: string, hooked: boolean, seq: number) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

/** `now` reads the clock: `Date.now` in a client. */
export function createModHookedStore(now: () => number): ModHookedStore {
  const said = new Map<
    string,
    { readonly hooked: boolean; readonly at: number; readonly seq: number }
  >();
  const listeners = new Set<() => void>();
  return {
    hookedFor: (component, seq) => {
      const entry = said.get(component);
      if (entry === undefined || entry.seq !== seq) return undefined;
      if (!entry.hooked && now() - entry.at >= UNHOOKED_FOR_MS) return undefined;
      return entry.hooked;
    },
    note: (component, hooked, seq) => {
      const entry = said.get(component);
      if (entry !== undefined && entry.hooked === hooked && entry.seq === seq) return;
      said.set(component, { hooked, at: now(), seq });
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * Whether the view's latest invalidation names `site` (its component, and its instance when
 * given), or names no site at all. Desktop re-asks a site, and forgets that a component is
 * unhooked, on the same match (cbf8a083c `he`).
 */
export function invalidationNames(
  invalidation: ModUiThreadView["invalidation"],
  site: { readonly component: string; readonly instanceId?: string } | null,
): boolean {
  const named: ReadonlyArray<ModUiSiteAddress> | undefined = invalidation.instances;
  return (
    named === undefined ||
    (site !== null &&
      named.some(
        (entry) =>
          entry.component === site.component &&
          (site.instanceId === undefined || entry.instanceId === site.instanceId),
      ))
  );
}

const DEFAULT_TOAST_MS = 4_000;
/** Desktop shows a mod toast for its asked time, capped at a minute, and never under 6 s. */
export const modToastTimeout = (timeoutMs: number | undefined) =>
  Math.max(
    timeoutMs === undefined || timeoutMs <= 0 ? DEFAULT_TOAST_MS : Math.min(timeoutMs, 60_000),
    6_000,
  );

type ModNotice = ModUiThreadView["notices"][number]["push"];
/** Desktop's `Kee`: `delay_ms`, else `at` from now, never negative. */
export function modNoticeWaitMs(
  notice: Extract<ModNotice, { type: "notify" }>,
  now: number,
): number {
  const wait =
    notice.delayMs !== undefined ? notice.delayMs : notice.at !== undefined ? notice.at - now : 0;
  return Number.isFinite(wait) ? Math.max(wait, 0) : 0;
}

type Question = ThreadPendingUserInput["questions"][number];

/** A question as the AskUserQuestion tool's input names it: what Desktop sends a mod. */
export const cliQuestion = (question: Question) => ({
  question: question.question,
  header: question.header,
  options: question.options.map((option) => ({
    label: option.label,
    description: option.description,
  })),
  multiSelect: question.multiSelect,
});

const textOr = (value: unknown, fallback: string) =>
  typeof value === "string" && value.trim() !== "" ? value : fallback;

/**
 * The card with the words a mod rewrote (Desktop's `lo`): question, header and option labels
 * change by position, while ids and option values stay, so the answer still reaches the tool.
 */
export function rewrittenQuestionPrompt(
  prompt: ThreadPendingUserInput,
  questions: unknown,
): ThreadPendingUserInput {
  if (!Array.isArray(questions)) return prompt;
  return {
    ...prompt,
    questions: prompt.questions.map((question, index) => {
      const given: unknown = questions[index];
      if (typeof given !== "object" || given === null) return question;
      const options: unknown = Reflect.get(given, "options");
      return {
        ...question,
        question: textOr(Reflect.get(given, "question"), question.question),
        header: textOr(Reflect.get(given, "header"), question.header),
        options: question.options.map((option, optionIndex) => {
          const rewritten: unknown = Array.isArray(options) ? options[optionIndex] : undefined;
          if (typeof rewritten !== "object" || rewritten === null) return option;
          return {
            ...option,
            label: textOr(Reflect.get(rewritten, "label"), option.label),
            description: textOr(Reflect.get(rewritten, "description"), option.description),
            value: option.value ?? option.label,
          };
        }),
      };
    }),
  };
}

/** A site's size in the mod's cells, and how far it is scrolled, as Desktop reports them. */
export interface SurfaceMetrics {
  readonly bodyColumns: number;
  readonly bodyRows: number;
  readonly offset: number;
}

const scrollOf = (metrics: SurfaceMetrics) => ({
  offset: metrics.offset,
  bodyRows: metrics.bodyRows,
});

/** What Desktop sends a mod for each site it asks to draw (spec 02 §2.8). */
export const MOD_SURFACE_PROPS = {
  AbovePrompt: (metrics: SurfaceMetrics, host: { readonly isWorking: boolean }) => ({
    hasSurvey: false,
    isWorking: host.isWorking,
    maxRows: 12,
    bodyColumns: metrics.bodyColumns,
    scroll: scrollOf(metrics),
    view: {},
  }),
  BesidePrompt: (metrics: SurfaceMetrics, host: { readonly isWorking: boolean }) => ({
    maxColumns: metrics.bodyColumns,
    floatRows: Math.min(14, metrics.bodyRows),
    floatColumns: metrics.bodyColumns,
    isWorking: host.isWorking,
    view: {},
  }),
  SessionMode: () => ({ modes: [] }),
  Pane: (
    metrics: SurfaceMetrics,
    pane: { readonly title: string; readonly isFocused: boolean },
  ) => ({
    title: pane.title,
    isFocused: pane.isFocused,
    bodyColumns: metrics.bodyColumns,
    // Desktop draws roster panes in its side dock (`placement:"dock"`); T3 has no rail.
    placement: "dock",
    scroll: scrollOf(metrics),
    view: {},
  }),
};

/**
 * The prompt a mod proposed with `$.prompt.suggest`, per thread. Desktop puts it where the
 * CLI's own prompt suggestion goes (c95e4d2cf `Vr`): ghost text in the empty composer, until
 * the person dismisses it or the next turn starts.
 */
let promptSuggestions: ReadonlyMap<string, string> = new Map();
const promptSuggestionListeners = new Set<() => void>();
const publishPromptSuggestions = (next: ReadonlyMap<string, string>) => {
  promptSuggestions = next;
  for (const listener of promptSuggestionListeners) listener();
};

export function suggestModPrompt(threadRef: ScopedThreadRef, text: string) {
  publishPromptSuggestions(new Map(promptSuggestions).set(scopedThreadKey(threadRef), text));
}

export function clearModPromptSuggestion(threadRef: ScopedThreadRef) {
  const key = scopedThreadKey(threadRef);
  if (!promptSuggestions.has(key)) return;
  const next = new Map(promptSuggestions);
  next.delete(key);
  publishPromptSuggestions(next);
}

export function subscribeModPromptSuggestions(listener: () => void): () => void {
  promptSuggestionListeners.add(listener);
  return () => promptSuggestionListeners.delete(listener);
}

export function modPromptSuggestionOf(threadRef: ScopedThreadRef | null): string | null {
  const text = threadRef === null ? undefined : promptSuggestions.get(scopedThreadKey(threadRef));
  return text === undefined ? null : text;
}
