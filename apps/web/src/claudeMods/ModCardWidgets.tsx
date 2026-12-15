import type { ModUiPane } from "@t3tools/contracts";

import { ModSurface } from "./ModSurface";
import { isWidgetPane } from "./ModPaneSurface";
import { type ModUiThread, useInstanceInvalidation, useModUiThread } from "./ModUiThread";

/**
 * The mod panes opened `placement: "widget"`, drawn in the thread details card. Desktop floats a
 * widget in a corner of the chat; T3's card holds that corner, so the hook reads `widget` with
 * the card's edges.
 */
export function ModCardWidgets() {
  const thread = useModUiThread();
  if (thread === null) return null;
  const widgets = thread.view.panes.panes.filter(isWidgetPane);
  if (widgets.length === 0) return null;
  return (
    <div
      data-thread-details-mod-widgets
      className="flex max-h-[min(24rem,45dvh)] flex-col gap-2 overflow-y-auto overscroll-contain px-3 py-2"
    >
      {widgets.map((pane) => (
        <ModCardWidget key={pane.id} thread={thread} pane={pane} />
      ))}
    </div>
  );
}

function ModCardWidget(props: { readonly thread: ModUiThread; readonly pane: ModUiPane }) {
  const { thread, pane } = props;
  const invalidation = useInstanceInvalidation(thread.view, {
    component: "Pane",
    instanceId: pane.id,
  });
  return (
    <ModSurface
      environmentId={thread.environmentId}
      threadId={thread.threadId}
      component="Pane"
      instanceId={pane.id}
      propsOf={(metrics) => ({
        title: pane.title,
        isFocused: thread.view.panes.focusedId === pane.id,
        bodyColumns: metrics.bodyColumns,
        placement: "widget",
        anchoredEdges: ["top", "right"],
        scroll: { offset: metrics.offset, bodyRows: metrics.bodyRows },
        view: {},
      })}
      surfaceCss=""
      invalidation={invalidation}
      cwd={thread.cwd}
      className="w-full min-w-0 text-sm [contain:paint]"
    />
  );
}
