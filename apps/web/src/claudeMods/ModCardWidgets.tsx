import type { ModUiPane } from "@t3tools/contracts/modUi";

import { useChatCanvas } from "~/components/chat/ChatCanvasContext";

import { ModSurface } from "./ModSurface";
import { isWidgetPane } from "./ModPaneSurface";
import { type ModUiThread, useInstanceInvalidation, useModUiThread } from "./ModUiThread";

/**
 * The mod panes opened `placement: "widget"`, drawn in the thread details card. Desktop floats a
 * widget in a corner of the chat, or stacks it in the rail beside the chat with no anchored edges.
 * T3's inline card is that rail; its popover floats over the chat's top-right corner.
 */
export function ModCardWidgets() {
  const thread = useModUiThread();
  const isInline = useChatCanvas()?.detailsCardPlacement != null;
  if (thread === null) return null;
  const widgets = thread.view.panes.panes.filter(isWidgetPane);
  if (widgets.length === 0) return null;
  return (
    <div data-thread-details-mod-widgets className="flex flex-col gap-2 px-4.5 py-2">
      {widgets.map((pane) => (
        <ModCardWidget key={pane.id} thread={thread} pane={pane} isInline={isInline} />
      ))}
    </div>
  );
}

// The card's rows are small type; a plain button (a mod's link-like press) takes the row's size, not the control size.
const CARD_CSS = "button[data-press-plain]{font-size:inherit;line-height:inherit}";

function ModCardWidget(props: {
  readonly thread: ModUiThread;
  readonly pane: ModUiPane;
  readonly isInline: boolean;
}) {
  const { thread, pane, isInline } = props;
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
        anchoredEdges: isInline ? [] : ["top", "right"],
        scroll: { offset: metrics.offset, bodyRows: metrics.bodyRows },
        view: {},
      })}
      surfaceCss={CARD_CSS}
      invalidation={invalidation}
      cwd={thread.cwd}
      className="w-full min-w-0 text-xs [contain:paint]"
    />
  );
}
