import type {
  EnvironmentId,
  ModUiAction,
  ModUiNode,
  ModUiRenderAnswer,
  ThreadId,
} from "@t3tools/contracts";
import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { modUiEnvironment } from "~/state/modUi";
import { useAtomCommand } from "~/state/use-atom-command";

import { ModClientFrame } from "./client/ModClientFrame";
import desktopShadowCss from "./engine/desktopShadow.css?inline";
import desktopTokensCss from "./engine/desktopTokens.css?inline";
import { drawTree, type EngineDrawing, type EngineHandlers } from "./engine/render";
import { ModShader } from "./shader/ModShader";
import { observeResize } from "~/lib/observeResize";
import { isDrawable, type SurfaceMetrics } from "./surfaces";

let engineSheets: ReadonlyArray<CSSStyleSheet> | null = null;
function sheetsOnce(): ReadonlyArray<CSSStyleSheet> {
  if (engineSheets !== null) return engineSheets;
  engineSheets = [desktopTokensCss, desktopShadowCss].map((css) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    return sheet;
  });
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
    const before = held.get(field.getAttribute("data-held-field") ?? "");
    if (before === undefined) continue;
    if (before.drawn === field.getAttribute("data-held-drawn")) field.value = before.value;
    if (before.selection !== null) {
      field.focus({ preventScroll: true });
      field.setSelectionRange(before.selection[0], before.selection[1]);
    }
  }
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
}

/**
 * One mod-drawn surface: asks the CLI for `component`'s tree, draws it into a shadow root with
 * Desktop's engine, and sends presses, input and choices back.
 */
export function ModSurface(props: ModSurfaceProps) {
  const { environmentId, threadId, component, instanceId, invalidation } = props;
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
  const [redraw, setRedraw] = useState(0);

  // One key for everything that asks for a new tree: the mod invalidated us, our props
  // changed, or we acted.
  const requestKey = JSON.stringify([
    environmentId,
    threadId,
    component,
    instanceId,
    invalidation,
    redraw,
    props.propsOf(metrics),
  ]);
  const requestTree = useEffectEvent((key: string, signal: AbortSignal) =>
    render(
      {
        environmentId,
        input: { threadId, request: { component, instanceId, props: props.propsOf(metrics) } },
      },
      { signal },
    ).then((result) => {
      if (!signal.aborted && result._tag === "Success") {
        setAnswer({ requestKey: key, value: result.value });
      }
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

  const drawAnswer = useEffectEvent((value: ModUiRenderAnswer | null) => {
    const host = hostRef.current;
    if (host === null) return;
    const { root, probe } = shadowOf(host);
    const send = (action: ModUiAction, thenRedraw: boolean) =>
      void act({ environmentId, input: { threadId, action } }).then(() => {
        if (thenRedraw) setRedraw((count) => count + 1);
      });
    const handlers: EngineHandlers = {
      press: (address) => send({ subtype: "ui_press", ...address }, true),
      input: (address) =>
        send({ subtype: "ui_input", ...address, component, instanceId }, address.kind === "submit"),
      select: (address) => send({ subtype: "ui_select", ...address, component, instanceId }, true),
    };
    const held = holdFields(root);
    const tree =
      value === null || !value.hooked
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
    // The close button's width is known only once drawn.
    if (props.reservedInline !== undefined) measure(host);
    // A tree with nothing to see (an engine slot asks for stock UI T3 does not have) hides the site.
    props.onDrawnChange?.(tree !== null && isDrawable(tree));
  });
  const shown = answer === null ? null : answer.value;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Draws the mod's tree into this surface's shadow root, which React does not own; the leaves it names come back as state for React to fill.
  useLayoutEffect(() => drawAnswer(shown), [shown]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reports the surface's size and scroll in cells to the mod; both come from the DOM.
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (host === null) return;
    const onChange = () => measure(host);
    const stopObserving = observeResize(host, onChange);
    host.addEventListener("scroll", onChange, { passive: true });
    onChange();
    return () => {
      stopObserving();
      host.removeEventListener("scroll", onChange);
    };
  }, []);

  return (
    <div ref={hostRef} data-engine-site="" data-plugin-drawn="" className={props.className}>
      {drawing === null || drawing.shader === null || drawing.svg === null ? null : (
        <div slot="engine-shader" style={{ position: "absolute", inset: 0 }}>
          <ModShader
            ir={drawing.shader.ir}
            svg={drawing.svg}
            {...shaderValues(drawing.shader.values)}
          />
        </div>
      )}
      {drawing?.leaves.map((leaf) =>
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
}
