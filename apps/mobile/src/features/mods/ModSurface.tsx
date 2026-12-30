import {
  isDrawable,
  type ModStockPlacement,
  modStockLayout,
  type SurfaceMetrics,
} from "@t3tools/client-runtime/state/mod-ui-tree";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  ModUiAction,
  ModUiClientNode,
  ModUiNode,
  ModUiRenderAnswer,
} from "@t3tools/contracts/modUi";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { modUiEnvironment } from "../../state/modUi";
import { useAtomCommand } from "../../state/use-atom-command";
import { notePress } from "./modActivation";
import { MOD_CELL, MOD_ROW } from "./modStyles";
import { ModClient } from "./ModClient";
import { ModTree, type ModTreeHandlers } from "./ModTree";
import { useModTokens } from "./ModUiThread";

/** Draws a surface's `Client` elements, each in its plugin's module frame. */
const clientOf =
  (environmentId: EnvironmentId, threadId: ThreadId, component: string, instanceId: string) =>
  (node: ModUiClientNode, cell: number) => (
    <ModClient
      key={`${node.owner.plugin}:${node.props.key}`}
      environmentId={environmentId}
      threadId={threadId}
      component={component}
      instanceId={instanceId}
      node={node}
      cell={cell}
    />
  );

/** A hooked row waits for its answer this long before the stock row shows `…`. */
const WITHHELD_MS = 5_000;

export interface ModSurfaceProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly component: string;
  readonly instanceId: string;
  readonly propsOf: (metrics: SurfaceMetrics) => Record<string, unknown>;
  readonly shapeTree?: (tree: ModUiNode) => ModUiNode;
  /** Bumps when the mod said this instance is stale. */
  readonly invalidation: number;
  /** The most rows the site shows, when it is not as tall as it lays out. */
  readonly maxHeight?: number;
  readonly style?: StyleProp<ViewStyle>;
  readonly onDrawnChange?: (isDrawn: boolean) => void;
  /**
   * The app's own UI for this site. With it the surface is an override: it shows the stock UI
   * until a mod draws, with the mod's props when it only rewrites them, and in the tree's engine
   * slots when the mod wraps it.
   */
  readonly renderStock?: (props: Readonly<Record<string, unknown>>) => ReactNode;
  readonly placement?: ModStockPlacement;
  readonly onHooked?: (hooked: boolean) => void;
  readonly onAnswer?: (answer: ModUiRenderAnswer) => void;
  /** A mod is known to hook this component: hold the stock row back until it answers. */
  readonly waitsForAnswer?: boolean;
}

/**
 * One mod-drawn site: asks the CLI for `component`'s tree, draws it natively, and sends presses,
 * input and choices back, asking again after each.
 */
export function ModSurface(props: ModSurfaceProps) {
  const { environmentId, threadId, component, instanceId, invalidation, renderStock } = props;
  const render = useAtomCommand(modUiEnvironment.render, { reportFailure: false });
  const act = useAtomCommand(modUiEnvironment.act, { reportFailure: false });
  const tokens = useModTokens();
  const reduceMotion = useReducedMotion();
  const [metrics, setMetrics] = useState<SurfaceMetrics>({
    bodyColumns: 1,
    bodyRows: 1,
    offset: 0,
  });
  const [answer, setAnswer] = useState<ModUiRenderAnswer | null>(null);
  const [redraw, setRedraw] = useState(0);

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
  const requestTree = useEffectEvent((_requestKey: string, signal: AbortSignal) =>
    render(
      {
        environmentId,
        input: { threadId, request: { component, instanceId, props: requestProps } },
      },
      { signal },
    ).then((result) => {
      if (signal.aborted || result._tag !== "Success") return;
      setAnswer(result.value);
      props.onHooked?.(result.value.hooked);
      props.onAnswer?.(result.value);
    }),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A render request to the CLI over RPC; a newer key aborts the one in flight.
  useEffect(() => {
    const controller = new AbortController();
    void requestTree(requestKey, controller.signal);
    return () => controller.abort();
  }, [requestKey]);

  const send = (action: ModUiAction, thenRedraw: boolean) =>
    void act({ environmentId, input: { threadId, action } }).then(() => {
      if (thenRedraw) setRedraw((count) => count + 1);
    });
  const handlers: ModTreeHandlers = {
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

  const placement = props.placement ?? "slot";
  const layout = modStockLayout(answer, placement);
  const keepsStock = renderStock !== undefined && layout.keepsStock;
  const stockBeside = renderStock !== undefined && layout.stockBeside;
  const stockProps: Readonly<Record<string, unknown>> =
    answer !== null && answer.hooked && !layout.isRefused ? answer.props : requestProps;
  const tree =
    answer === null || !answer.hooked || keepsStock
      ? null
      : props.shapeTree === undefined
        ? answer.tree
        : props.shapeTree(answer.tree);
  const isDrawn = tree !== null && isDrawable(tree);
  const reportDrawn = useEffectEvent((drawn: boolean) => props.onDrawnChange?.(drawn));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Tells the host whether the mod drew anything, so it shows or hides the site's chrome.
  useEffect(() => reportDrawn(isDrawn), [isDrawn]);

  // A row a mod hooks stays hidden until it answers, then shows `…` after 5 s.
  const isWithheld = renderStock !== undefined && props.waitsForAnswer === true && answer === null;
  const [isLate, setLate] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A timer that gives up holding back a row the mod has not answered.
  useEffect(() => {
    if (!isWithheld) return undefined;
    const timer = setTimeout(() => setLate(true), WITHHELD_MS);
    return () => clearTimeout(timer);
  }, [isWithheld]);

  const drawing = (
    <View
      style={[props.style, isDrawn ? null : { height: 0, overflow: "hidden" }]}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        const rows = props.maxHeight === undefined ? height : props.maxHeight;
        const next = {
          bodyColumns: Math.max(1, Math.floor(width / MOD_CELL)),
          bodyRows: Math.max(1, Math.floor(rows / MOD_ROW)),
          offset: 0,
        };
        if (next.bodyColumns !== metrics.bodyColumns || next.bodyRows !== metrics.bodyRows) {
          setMetrics(next);
        }
      }}
    >
      {tree === null ? null : (
        <ModTree
          tree={tree}
          tokens={tokens}
          handlers={handlers}
          reduceMotion={reduceMotion}
          engine={
            renderStock === undefined || stockBeside ? undefined : () => renderStock(stockProps)
          }
          drawClient={clientOf(environmentId, threadId, component, instanceId)}
        />
      )}
    </View>
  );
  if (renderStock === undefined) return drawing;
  return (
    <>
      {!keepsStock ? null : isWithheld && !isLate ? (
        <View style={{ opacity: 0 }}>{renderStock(requestProps)}</View>
      ) : (
        renderStock(isWithheld ? { ...requestProps, text: "…" } : stockProps)
      )}
      {keepsStock ? null : drawing}
      {stockBeside ? renderStock(stockProps) : null}
    </>
  );
}
