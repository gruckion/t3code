import type { ReactNode } from "react";

import { type ModStockPlacement, ModSurface } from "./ModSurface";
import { useHookedFor, useInstanceInvalidation, useModUiThread } from "./ModUiThread";

/** A component Desktop asks for in place of one of its own rows or controls. */
export type ModSiteComponent =
  | "UserMessage"
  | "AssistantMessage"
  | "ToolUse"
  | "ToolResult"
  | "ToolGroup"
  | "CommandOutput"
  | "AskUserQuestion"
  | "Spinner";

export interface ModSiteProps<P extends Readonly<Record<string, unknown>>> {
  readonly component: ModSiteComponent;
  readonly instanceId: string;
  /** What Desktop sends for this component (spec 02 §2.8). */
  readonly props: P;
  /**
   * The app's own UI from `props`: as sent, or as a mod rewrote them. It must read every prop
   * a mod may rewrite (usually `text`).
   */
  readonly renderStock: (props: Readonly<Record<string, unknown>>) => ReactNode;
  /** Where the stock UI goes beside a drawn tree (Desktop's per-component options). */
  readonly placement?: ModStockPlacement;
}

/**
 * An override site (Desktop's `withEngineMessageRow`): in a Claude thread whose CLI serves mod
 * UI, a mod may rewrite the row's props, wrap the row in its own tree, or replace it. Anywhere
 * else, and for components no mod hooks, the stock row draws as it always does.
 */
export function ModSite<P extends Readonly<Record<string, unknown>>>(props: ModSiteProps<P>) {
  const thread = useModUiThread();
  const view = thread === null ? null : thread.view;
  const componentSeq = useInstanceInvalidation(view, { component: props.component });
  const hooked = useHookedFor(thread, props.component, componentSeq);
  const invalidation = useInstanceInvalidation(view, {
    component: props.component,
    instanceId: props.instanceId,
  });
  if (thread === null || hooked === false) return props.renderStock(props.props);
  const sent = props.props;
  return (
    <ModSurface
      environmentId={thread.environmentId}
      threadId={thread.threadId}
      component={props.component}
      instanceId={props.instanceId}
      propsOf={() => sent}
      surfaceCss=""
      invalidation={invalidation}
      cwd={thread.cwd}
      renderStock={props.renderStock}
      {...(props.placement === undefined ? {} : { placement: props.placement })}
      waitsForAnswer={hooked === true}
      onHooked={(isHooked) => thread.hooked.note(props.component, isHooked, componentSeq)}
    />
  );
}
