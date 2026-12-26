import type { ModUiNode } from "@t3tools/contracts/modUi";
import { useState } from "react";

import { ModSurface } from "./ModSurface";
import { useHookedFor, useInstanceInvalidation, useModUiThread } from "./ModUiThread";
import type { SurfaceMetrics } from "@t3tools/client-runtime/state/mod-ui-tree";

export interface ModDrawingProps {
  readonly component: "ToolGroup" | "BesidePrompt";
  readonly instanceId: string;
  readonly propsOf: (metrics: SurfaceMetrics) => Record<string, unknown>;
  readonly surfaceCss: string;
  readonly shapeTree?: (tree: ModUiNode) => ModUiNode;
  /** Classes for the drawing once it shows something. */
  readonly className: string;
  /** Classes while it shows nothing: `hidden`, or `invisible` for a site that must measure. */
  readonly blankClassName: string;
}

/**
 * A drawing a mod adds beside the app's own UI, with no stock UI of its own (Desktop's
 * `EngineToolGroupDrawing`, `EngineBesidePrompt`): asked only while a mod may hook the
 * component, and shown only when its tree draws something a person sees.
 */
export function ModDrawing(props: ModDrawingProps) {
  const thread = useModUiThread();
  const view = thread === null ? null : thread.view;
  const componentSeq = useInstanceInvalidation(view, { component: props.component });
  const hooked = useHookedFor(thread, props.component, componentSeq);
  const invalidation = useInstanceInvalidation(view, {
    component: props.component,
    instanceId: props.instanceId,
  });
  const [isDrawn, setDrawn] = useState(false);
  if (thread === null || hooked === false) return null;
  return (
    <ModSurface
      environmentId={thread.environmentId}
      threadId={thread.threadId}
      component={props.component}
      instanceId={props.instanceId}
      propsOf={props.propsOf}
      surfaceCss={props.surfaceCss}
      {...(props.shapeTree === undefined ? {} : { shapeTree: props.shapeTree })}
      invalidation={invalidation}
      cwd={thread.cwd}
      onDrawnChange={setDrawn}
      onHooked={(isHooked) => thread.hooked.note(props.component, isHooked, componentSeq)}
      className={isDrawn ? props.className : props.blankClassName}
    />
  );
}
