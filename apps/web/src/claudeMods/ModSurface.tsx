import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModUiAction, ModUiNode, ModUiRenderAnswer } from "@t3tools/contracts/modUi";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { modUiEnvironment } from "~/state/modUi";
import { useAtomCommand } from "~/state/use-atom-command";

import { notePress } from "./activation";
import { ModClientFrame } from "./client/ModClientFrame";
import desktopShadowCss from "./engine/desktopShadow.css?inline";
import desktopTokensCss from "./engine/desktopTokens.css?inline";
import { drawTree, type EngineDrawing, type EngineHandlers } from "./engine/render";
import { ModShader } from "./shader/ModShader";
import { observeResize } from "~/lib/observeResize";
import { isDrawable, type SurfaceMetrics } from "./surfaces";
import { paletteShadowSheet } from "./theme/themeState";

let engineSheets: ReadonlyArray<CSSStyleSheet> | null = null;
function sheetsOnce(): ReadonlyArray<CSSStyleSheet> {
  if (engineSheets !== null) return engineSheets;
  engineSheets = [
    ...[desktopTokensCss, desktopShadowCss].map((css) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      return sheet;
    }),
    // A mod theme's palette over Desktop's stock tokens; empty while no palette is on.
    paletteShadowSheet(),
  ];
  return engineSheets;
}

/** The wire sends a Shader's `values` as a number array; anything else plays the defaults. */
function shaderValues(values: unknown): { readonly values?: ReadonlyArray<number> } {
  return Array.isArray(values) && values.every((value) => typeof value === "number")
    ? { values }
    : {};
}

const sameMetrics = (a: SurfaceMetrics, b: SurfaceMetrics) =>
  a.bodyColumns === b.bodyColumns && a.bodyRows === b.bodyRows && a.offset === b.offset;

/** A tree that is only the engine's slot keeps the stock row, with the mod's props. */
const isLoneEngine = (tree: ModUiNode): boolean =>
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

/** Desktop's frame around a drawn transcript row (`Xy` in c2719cf1b). */
const ROW_FRAME: CSSProperties = {
  contain: "paint",
  minWidth: 0,
  overflow: "var(--engine-message-overflow, auto)",
  overflowClipMargin: "var(--engine-site-bleed, 0px)",
};
/** A hooked row waits for its answer this long before the stock row shows `…`. */
const WITHHELD_MS = 5_000;

interface HeldField {
  readonly value: string;
  readonly drawn: string | null;
  readonly selection: readonly [number | null, number | null] | null;
}
/** What a person typed survives a redraw unless the mod drew a new value for that field. */
function holdFields(root: ShadowRoot): Map<string, HeldField> {
  const held = new Map<string, HeldField>();
  const focused = root.activeElement;
  for (const field of root.querySelectorAll("[data-held-field]")) {
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) continue;
    const key = field.getAttribute("data-held-field");
    if (key === null) continue;
    held.set(key, {
      value: field.value,
      drawn: field.getAttribute("data-held-drawn"),
      selection: field === focused ? [field.selectionStart, field.selectionEnd] : null,
    });
  }
  return held;
}
function restoreFields(root: ShadowRoot, held: Map<string, HeldField>) {
  for (const field of root.querySelectorAll("[data-held-field]")) {
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) continue;
    const key = field.getAttribute("data-held-field");
    const before = key === null ? undefined : held.get(key);
    if (before === undefined) continue;
    if (before.drawn === field.getAttribute("data-held-drawn")) field.value = before.value;
    if (before.selection !== null) {
      field.focus({ preventScroll: true });
      field.setSelectionRange(before.selection[0], before.selection[1]);
    }
  }
}

/** The element a focus names: a button by its press key, or a field by its held key. */
function elementOf(root: ShadowRoot, plugin: string, key: string): HTMLElement | null {
  for (const element of root.querySelectorAll("[data-press-key], [data-held-key]")) {
    if (!(element instanceof HTMLElement)) continue;
    const owner =
      element.getAttribute("data-press-plugin") ?? element.getAttribute("data-held-owner");
    const named = element.getAttribute("data-press-key") ?? element.getAttribute("data-held-key");
    if (owner !== plugin || named !== key) continue;
    const field = element.querySelector("input, textarea, button");
    return element instanceof HTMLFormElement && field instanceof HTMLElement ? field : element;
  }
  return null;
}
const TYPING_TARGETS = 'input,textarea,select,[contenteditable],[role="combobox"]';
/**
 * A key that presses a button by its `hotkey` (Desktop's `kf`): a letter or digit with no
 * modifier, while focus is on the surface and not in a field, when one plugin owns the key.
 */
function hotkeyButton(root: ShadowRoot, event: KeyboardEvent): HTMLButtonElement | null {
  const key =
    event.key.length === 1 && /^[0-9a-z]$/i.test(event.key) ? event.key.toLowerCase() : "";
  const isModified =
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    (event.shiftKey && !/^[0-9]$/.test(key)) ||
    event.isComposing;
  if (key === "" || isModified) return null;
  const target = event.composedPath()[0];
  if (target instanceof Element && target.closest(TYPING_TARGETS) !== null) return null;
  const buttons = Array.from(
    root.querySelectorAll<HTMLButtonElement>(`button[data-press-hotkey="${key}"]`),
  ).filter((button) => button.getBoundingClientRect().height > 0);
  const owners = new Set(buttons.map((button) => button.getAttribute("data-press-plugin")));
  return owners.size === 1 ? (buttons.at(-1) ?? null) : null;
}

/** The mod element the person's focus is on, as `ui_focus` names it. */
function focusedElement(
  root: ShadowRoot,
): { readonly plugin: string; readonly key: string } | null {
  const active = root.activeElement;
  if (!(active instanceof HTMLElement)) return null;
  const owner = active.closest("[data-press-plugin], [data-held-owner]");
  if (owner === null) return null;
  const plugin = owner.getAttribute("data-press-plugin") ?? owner.getAttribute("data-held-owner");
  const key = owner.getAttribute("data-press-key") ?? owner.getAttribute("data-held-key");
  return plugin === null || key === null ? null : { plugin, key };
}

export interface ModSurfaceProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly component: string;
  readonly instanceId: string;
  readonly propsOf: (metrics: SurfaceMetrics) => Record<string, unknown>;
  readonly surfaceCss: string;
  readonly shapeTree?: (tree: ModUiNode) => ModUiNode;
  readonly reservedInline?: (root: ShadowRoot) => number;
  /** Bumps when the mod said this instance is stale. */
  readonly invalidation: number;
  readonly cwd: string | undefined;
  readonly className?: string;
  readonly onDrawnChange?: (isDrawn: boolean) => void;
  /**
   * The app's own UI for this site. With it the surface is an override: it shows the stock UI
   * until a mod draws, with the mod's props when it only rewrites them, and in the tree's engine
   * slots when the mod wraps it.
   */
  readonly renderStock?: (props: Readonly<Record<string, unknown>>) => ReactNode;
  /** Where the stock UI goes beside a drawn tree; `slot` when not given. */
  readonly placement?: ModStockPlacement;
  /** Tells the thread whether a mod hooks this component. */
  readonly onHooked?: (hooked: boolean) => void;
  /** Every answer as it lands, for a site that reads the mod's props (AgentRow's label). */
  readonly onAnswer?: (answer: ModUiRenderAnswer) => void;
  /** A mod is known to hook this component: hold the stock row back until it answers. */
  readonly waitsForAnswer?: boolean;
  /** The mod's last `$.ui.focus` and `$.ui.scroll` for this site. */
  readonly focusRequest?: { readonly seq: number; readonly plugin: string; readonly key: string };
  readonly scrollRequest?: {
    readonly seq: number;
    readonly offset: number;
    readonly followEnd: boolean;
  };
  /** The person's focus entered or left the surface. */
  readonly onHeldChange?: (isHeld: boolean) => void;
  /** Pane and band only: tell the CLI when the person scrolls or moves focus. */
  readonly reportsScrollAndFocus?: boolean;
  /** Called with the host element, so a pane can move focus into it. */
  readonly hostRef?: (host: HTMLDivElement | null) => void;
}

/**
 * One mod-drawn surface: asks the CLI for `component`'s tree, draws it into a shadow root with
 * Desktop's engine, and sends presses, input and choices back.
 */
export function ModSurface(props: ModSurfaceProps) {
  const {
    environmentId,
    threadId,
    component,
    instanceId,
    invalidation,
    renderStock: stock,
  } = props;
  const render = useAtomCommand(modUiEnvironment.render, { reportFailure: false });
  const act = useAtomCommand(modUiEnvironment.act, { reportFailure: false });
  const hostRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<{ readonly root: ShadowRoot; readonly probe: HTMLElement } | null>(null);
  const [metrics, setMetrics] = useState<SurfaceMetrics>({
    bodyColumns: 1,
    bodyRows: 1,
    offset: 0,
  });
  const [answer, setAnswer] = useState<{
    readonly requestKey: string;
    readonly value: ModUiRenderAnswer;
  } | null>(null);
  const [drawing, setDrawing] = useState<EngineDrawing | null>(null);
  const [engineRefs, setEngineRefs] = useState<ReadonlyArray<string>>([]);
  const [redraw, setRedraw] = useState(0);

  // One key for everything that asks for a new tree: the mod invalidated us, our props
  // changed, or we acted.
  const requestProps = props.propsOf(metrics);
  const requestKey = JSON.stringify([
    environmentId,
    threadId,
    component,
    instanceId,
    invalidation,
    redraw,
    requestProps,
  ]);
  const requestTree = useEffectEvent((key: string, signal: AbortSignal) =>
    render(
      {
        environmentId,
        input: { threadId, request: { component, instanceId, props: props.propsOf(metrics) } },
      },
      { signal },
    ).then((result) => {
      if (signal.aborted || result._tag !== "Success") return;
      setAnswer({ requestKey: key, value: result.value });
      props.onHooked?.(result.value.hooked);
      props.onAnswer?.(result.value);
    }),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A render request to the CLI over RPC; a newer key aborts the one in flight.
  useLayoutEffect(() => {
    const controller = new AbortController();
    void requestTree(requestKey, controller.signal);
    return () => controller.abort();
  }, [requestKey]);

  const shadowOf = (host: HTMLDivElement) => {
    if (shadowRef.current !== null) return shadowRef.current;
    const root = host.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [...sheetsOnce()];
    const probe = document.createElement("span");
    probe.setAttribute("data-engine-probe", "");
    probe.setAttribute("aria-hidden", "true");
    probe.setAttribute(
      "style",
      "position:absolute;visibility:hidden;pointer-events:none;width:1ch;height:1lh",
    );
    root.appendChild(probe);
    shadowRef.current = { root, probe };
    return shadowRef.current;
  };

  const measure = useEffectEvent((host: HTMLDivElement) => {
    const { root, probe } = shadowOf(host);
    const cell = probe.getBoundingClientRect();
    if (cell.width <= 0 || cell.height <= 0) return;
    // As Desktop measures a site: columns inside the padding and any reserved end, rows up to
    // the site's max height (its full height when it has none).
    const box = getComputedStyle(host);
    const padX = Number.parseFloat(box.paddingLeft) + Number.parseFloat(box.paddingRight);
    const padY = Number.parseFloat(box.paddingTop) + Number.parseFloat(box.paddingBottom);
    const maxHeight = Number.parseFloat(box.maxHeight);
    const reserved = props.reservedInline === undefined ? 0 : props.reservedInline(root);
    const next = {
      bodyColumns: Math.max(1, Math.floor((host.clientWidth - padX - reserved) / cell.width)),
      bodyRows: Math.max(
        1,
        Math.floor(
          (Number.isFinite(maxHeight) ? maxHeight - padY : host.clientHeight - padY) / cell.height,
        ),
      ),
      offset: Math.max(0, Math.round(host.scrollTop / cell.height)),
    };
    setMetrics((current) => (sameMetrics(current, next) ? current : next));
  });

  const shown = answer === null ? null : answer.value;
  const placement = props.placement ?? "slot";
  // keepsPlace refuses a tree with no engine slot: the stock UI draws as sent.
  const isRefused =
    shown !== null && shown.hooked && placement === "keepsPlace" && !hasEngine(shown.tree);
  const keepsStock =
    stock !== undefined &&
    (shown === null ||
      !shown.hooked ||
      placement === "onlyRewrites" ||
      isRefused ||
      isLoneEngine(shown.tree) ||
      (placement === "inkOnly" && hasEngine(shown.tree) && !isDrawable(shown.tree)));
  // The stock UI draws after the tree rather than in its slots.
  const stockBeside = stock !== undefined && !keepsStock && placement === "keepsPlace";

  const drawAnswer = useEffectEvent((value: ModUiRenderAnswer | null) => {
    const host = hostRef.current;
    if (host === null) return;
    const { root, probe } = shadowOf(host);
    const send = (action: ModUiAction, thenRedraw: boolean) =>
      void act({ environmentId, input: { threadId, action } }).then(() => {
        if (thenRedraw) setRedraw((count) => count + 1);
      });
    const handlers: EngineHandlers = {
      press: (address) => {
        notePress();
        send({ subtype: "ui_press", ...address }, true);
      },
      input: (address) =>
        send({ subtype: "ui_input", ...address, component, instanceId }, address.kind === "submit"),
      select: (address) => {
        notePress();
        send({ subtype: "ui_select", ...address, component, instanceId }, true);
      },
    };
    const held = holdFields(root);
    const tree =
      value === null || !value.hooked || (stock !== undefined && keepsStock)
        ? null
        : props.shapeTree === undefined
          ? value.tree
          : props.shapeTree(value.tree);
    const drawn = tree === null ? null : drawTree(tree, handlers, { isWide: true });
    const style = document.createElement("style");
    style.textContent = props.surfaceCss + (drawn === null ? "" : drawn.hoverRules.join(""));
    const backdrop = document.createElement("slot");
    backdrop.setAttribute("name", "engine-shader");
    backdrop.setAttribute("style", "position:absolute;inset:0;z-index:-1;pointer-events:none");
    root.replaceChildren(
      style,
      probe,
      ...(drawn === null || drawn.shader === null ? [] : [backdrop]),
      ...(drawn === null || drawn.root === null ? [] : [drawn.root]),
    );
    restoreFields(root, held);
    const autofocus = root.querySelector("[data-engine-autofocus]");
    if (
      autofocus instanceof HTMLElement &&
      root.activeElement === null &&
      document.activeElement === document.body
    ) {
      autofocus.focus({ preventScroll: true });
    }
    setDrawing(drawn);
    setEngineRefs(
      drawn === null
        ? []
        : Array.from(root.querySelectorAll("slot[data-engine-ref]"), (slot) =>
            slot.getAttribute("name"),
          ).filter((name): name is string => name !== null),
    );
    // The close button's width is known only once drawn.
    if (props.reservedInline !== undefined) measure(host);
    // A tree with nothing to see (an engine slot asks for stock UI T3 does not have) hides the site.
    props.onDrawnChange?.(tree !== null && isDrawable(tree));
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Draws the mod's tree into this surface's shadow root, which React does not own; the leaves it names come back as state for React to fill.
  useLayoutEffect(() => drawAnswer(shown), [shown]);

  // The person's scroll and focus reach the CLI for a Pane or the band (Desktop's `ui_scroll`,
  // `ui_focus`); its answer may refuse or move them, so redraw after either.
  const reportedOffset = useRef(0);
  const scrollReport = useRef(0);
  const reportScroll = useEffectEvent((host: HTMLDivElement) => {
    if (props.reportsScrollAndFocus !== true) return;
    const cell = shadowOf(host).probe.getBoundingClientRect();
    if (cell.height <= 0) return;
    const offset = Math.max(0, Math.round(host.scrollTop / cell.height));
    if (offset === reportedOffset.current) return;
    const by = offset - reportedOffset.current;
    reportedOffset.current = offset;
    const report = (scrollReport.current += 1);
    void act({
      environmentId,
      input: {
        threadId,
        action: {
          subtype: "ui_scroll",
          component,
          instanceId,
          offset,
          by,
          bodyRows: Math.max(1, Math.floor(host.clientHeight / cell.height)),
          contentRows: Math.max(1, Math.ceil(host.scrollHeight / cell.height)),
        },
      },
    }).then((result) => {
      // A hook may refuse the move or send it elsewhere; the answer says where it landed.
      if (result._tag !== "Success" || report !== scrollReport.current) return;
      const moved = result.value.offset;
      if (result.value.follow_end === true) host.scrollTop = host.scrollHeight;
      else if (typeof moved === "number" && moved !== offset) {
        reportedOffset.current = moved;
        host.scrollTop = moved * cell.height;
      }
    });
  });
  const reportFocus = useEffectEvent((isHeld: boolean) => {
    props.onHeldChange?.(isHeld);
    if (props.reportsScrollAndFocus !== true) return;
    const root = shadowRef.current?.root;
    const element = root === undefined ? null : focusedElement(root);
    void act({
      environmentId,
      input: {
        threadId,
        action: {
          subtype: "ui_focus",
          component,
          instanceId,
          isHeld,
          by: "person",
          ...(element === null ? {} : { element }),
        },
      },
    });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reports the surface's size, scroll and focus to the mod; all come from the DOM.
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (host === null) return;
    const onChange = () => measure(host);
    let scrollFrame = 0;
    const onScroll = () => {
      onChange();
      if (scrollFrame === 0) {
        scrollFrame = window.requestAnimationFrame(() => {
          scrollFrame = 0;
          reportScroll(host);
        });
      }
    };
    let isHeld = false;
    const onFocusChange = () => {
      const next = host.matches(":focus-within");
      if (next === isHeld) return;
      isHeld = next;
      reportFocus(next);
    };
    // Focus that moves between two of the surface's elements leaves and comes back at once.
    const onFocusOut = () => queueMicrotask(onFocusChange);
    const onKeyDown = (event: KeyboardEvent) => {
      const root = shadowRef.current?.root;
      const button =
        root === undefined || event.defaultPrevented ? null : hotkeyButton(root, event);
      if (button === null) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) button.click();
    };
    host.addEventListener("keydown", onKeyDown);
    const stopObserving = observeResize(host, onChange);
    host.addEventListener("scroll", onScroll, { passive: true });
    host.addEventListener("focusin", onFocusChange);
    host.addEventListener("focusout", onFocusOut);
    onChange();
    return () => {
      stopObserving();
      window.cancelAnimationFrame(scrollFrame);
      host.removeEventListener("scroll", onScroll);
      host.removeEventListener("focusin", onFocusChange);
      host.removeEventListener("focusout", onFocusOut);
      host.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  // The mod moved focus or scrolled this site.
  const focusSeq = props.focusRequest?.seq ?? 0;
  const applyFocus = useEffectEvent((_seq: number) => {
    const request = props.focusRequest;
    const root = shadowRef.current?.root;
    if (request === undefined || root === undefined) return;
    elementOf(root, request.plugin, request.key)?.focus({ preventScroll: false });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Moves DOM focus inside the shadow root when the mod asks.
  useEffect(() => applyFocus(focusSeq), [focusSeq]);
  const scrollSeq = props.scrollRequest?.seq ?? 0;
  const applyScroll = useEffectEvent((_seq: number) => {
    const request = props.scrollRequest;
    const host = hostRef.current;
    if (request === undefined || host === null) return;
    const cell = shadowOf(host).probe.getBoundingClientRect();
    host.scrollTop = request.followEnd
      ? host.scrollHeight
      : request.offset * Math.max(1, cell.height);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Scrolls the host when the mod asks.
  useEffect(() => applyScroll(scrollSeq), [scrollSeq]);

  // A row a mod hooks stays hidden until it answers, then shows `…` after 5 s.
  const isWithheld = stock !== undefined && props.waitsForAnswer === true && shown === null;
  const [isLate, setLate] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A timer that gives up holding back a row the mod has not answered.
  useEffect(() => {
    if (!isWithheld) return undefined;
    const timer = window.setTimeout(() => setLate(true), WITHHELD_MS);
    return () => window.clearTimeout(timer);
  }, [isWithheld]);

  const stockProps: Readonly<Record<string, unknown>> =
    shown !== null && shown.hooked && !isRefused ? shown.props : requestProps;
  const leaves = drawing?.leaves ?? [];
  const host = (
    <div
      ref={(element) => {
        hostRef.current = element;
        props.hostRef?.(element);
      }}
      data-engine-site={component}
      data-plugin-drawn=""
      tabIndex={-1}
      className={keepsStock ? "hidden" : props.className}
      style={stock === undefined || keepsStock ? undefined : ROW_FRAME}
    >
      {drawing === null || drawing.shader === null || drawing.svg === null ? null : (
        <div slot="engine-shader" style={{ position: "absolute", inset: 0 }}>
          <ModShader
            ir={drawing.shader.ir}
            svg={drawing.svg}
            {...shaderValues(drawing.shader.values)}
          />
        </div>
      )}
      {stock === undefined || stockBeside
        ? null
        : engineRefs.map((slot) => (
            <div key={slot} slot={slot} style={{ display: "contents" }}>
              {stock(stockProps)}
            </div>
          ))}
      {leaves.map((leaf) =>
        leaf.node.type === "Client" ? (
          <div key={leaf.slot} slot={leaf.slot} style={{ display: "contents" }}>
            <ModClientFrame
              environmentId={environmentId}
              threadId={threadId}
              component={component}
              instanceId={instanceId}
              node={leaf.node}
            />
          </div>
        ) : leaf.node.type === "Code" ? (
          <pre key={leaf.slot} slot={leaf.slot} className="m-0 overflow-x-auto font-mono text-xs">
            <code>{leaf.node.props.source}</code>
          </pre>
        ) : (
          <div key={leaf.slot} slot={leaf.slot}>
            <ChatMarkdown text={leaf.node.props.text} cwd={props.cwd} />
          </div>
        ),
      )}
    </div>
  );
  // The host keeps one place in the tree, so showing or dropping the stock row never remounts
  // it and loses its shadow root.
  return (
    <>
      {stock === undefined || !keepsStock ? null : isWithheld && !isLate ? (
        <div data-engine-withheld="" style={{ display: "contents", visibility: "hidden" }}>
          {stock(requestProps)}
        </div>
      ) : (
        <div data-engine-native={component} style={{ display: "contents" }}>
          {stock(isWithheld ? { ...requestProps, text: "…" } : stockProps)}
        </div>
      )}
      {host}
      {stockBeside ? (
        <div data-engine-native={component} style={{ display: "contents" }}>
          {stock(stockProps)}
        </div>
      ) : null}
    </>
  );
}
