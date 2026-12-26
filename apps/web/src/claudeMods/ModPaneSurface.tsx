/*
 * Ported from Claude Desktop 7.37095.0 (ion-dist.asar c2719cf1b-BsXEVHH6.js: `mh`, `ph`, `dh`
 * for the pane host, `uh` for its placeholder, `_r`/`vr` for the roster calls, `Mr`/`Nr` for a
 * pane that asks for focus, and c95e4d2cf-BIj2DkPt.js `nl` for Escape).
 */
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ModUiPane } from "@t3tools/contracts/modUi";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { scopedThreadKey } from "@t3tools/client-runtime/environment";

import {
  type ModPaneSurface,
  modPaneSurfaceId,
  selectThreadRightPanelState,
  type ThreadRightPanelState,
  useRightPanelStore,
} from "~/rightPanelStore";
import { modUiEnvironment } from "~/state/modUi";
import { useAtomCommand } from "~/state/use-atom-command";

import { ModSurface } from "./ModSurface";
import { useInstanceInvalidation, useModUiThread } from "./ModUiThread";

/** Focus a pane's body, unless the person is typing somewhere else (Desktop's `Ar`). */
function mayTakeFocus(plugin: string): boolean {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  if (active === null || active === document.body) return true;
  const owner =
    active.closest("[data-held-owner]")?.getAttribute("data-held-owner") ??
    active.closest("[data-press-plugin]")?.getAttribute("data-press-plugin");
  if (owner === plugin) return true;
  const text =
    active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement
      ? active.value
      : (active.textContent ?? "");
  const hasDialog = document.querySelector("[role=dialog]:not([hidden]), [role=alertdialog]");
  return text.trim() === "" && hasDialog === null;
}

/**
 * A pane opened `placement: "widget"` sits in the thread details card instead of a tab, as
 * Desktop seats a widget beside the chat rather than in its dock.
 */
export const isWidgetPane = (pane: ModUiPane) => pane.placement === "widget";

/**
 * Keeps a Claude thread's mod pane tabs in step with the CLI's pane roster, as Desktop's pane
 * tile does: a pane a mod opens appears as a tab and shows, one it closes goes away, and one
 * that asks for focus is shown and focused. Choosing a tab tells the CLI which pane shows
 * (`ui_pane_show`); closing one asks it to close (`ui_close`), and a refused close keeps the tab.
 */
export function ModPaneRosterSync(props: { readonly threadRef: ScopedThreadRef }) {
  const { threadRef } = props;
  const thread = useModUiThread();
  const act = useAtomCommand(modUiEnvironment.act, { reportFailure: false });
  const roster = thread === null ? null : thread.view.panes;
  const seenPanes = useRef<ReadonlySet<string>>(new Set());
  const seenFocusRequest = useRef<string | null>(null);
  const closing = useRef(new Set<string>());
  // The panes this sync gave a tab: one of those gone from the panel is one the person closed.
  const tabbed = useRef<ReadonlySet<string>>(new Set());
  const [refused, setRefused] = useState(0);

  const sync = useEffectEvent((_rosterKey: string, _refused: number) => {
    const panes = roster === null ? [] : roster.panes.filter((pane) => !isWidgetPane(pane));
    const requested = roster === null ? null : roster.focusRequestedId;
    const opened = panes.find((pane) => !seenPanes.current.has(pane.id));
    seenPanes.current = new Set(panes.map((pane) => pane.id));
    for (const id of closing.current) {
      if (!seenPanes.current.has(id)) closing.current.delete(id);
    }
    const isNewRequest =
      requested !== null &&
      requested !== seenFocusRequest.current &&
      panes.some((pane) => pane.id === requested);
    seenFocusRequest.current = requested;
    const reveal = isNewRequest ? requested : (opened?.id ?? null);
    const shown = panes.filter((pane) => !closing.current.has(pane.id));
    tabbed.current = new Set(shown.map((pane) => pane.id));
    useRightPanelStore.getState().syncModPanes(
      threadRef,
      shown.map((pane) => ({
        id: pane.id,
        title: pane.title === "" ? pane.id : pane.title,
        plugin: pane.plugin,
      })),
      reveal,
    );
    if (!isNewRequest) return;
    const pane = panes.find((entry) => entry.id === requested);
    // Desktop shows the asking pane and focuses its body once it is on screen.
    window.requestAnimationFrame(() => {
      if (pane === undefined || !mayTakeFocus(pane.plugin)) return;
      const host = document.querySelector(
        `[data-mod-pane="${CSS.escape(modPaneSurfaceId(pane.id))}"] [data-engine-site]`,
      );
      if (host instanceof HTMLElement) host.focus({ preventScroll: true });
    });
  });
  const rosterKey = JSON.stringify(roster);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Mirrors the CLI's live pane roster into the right panel's tabs.
  useEffect(() => sync(rosterKey, refused), [rosterKey, refused]);

  const onPanelChange = useEffectEvent((state: ThreadRightPanelState) => {
    if (thread === null || roster === null) return;
    const { environmentId, threadId } = thread;
    const tabs = new Set(
      state.surfaces.flatMap((surface) => (surface.kind === "mod-pane" ? [surface.paneId] : [])),
    );
    for (const id of tabbed.current) {
      if (tabs.has(id) || closing.current.has(id)) continue;
      closing.current.add(id);
      void act({ environmentId, input: { threadId, action: { subtype: "ui_close", id } } }).then(
        (result) => {
          if (result._tag === "Success" && result.value.closed === true) return;
          closing.current.delete(id);
          setRefused((count) => count + 1);
        },
      );
    }
    const active = state.surfaces.find((surface) => surface.id === state.activeSurfaceId);
    if (active?.kind === "mod-pane" && state.isOpen && active.paneId !== roster.shownId) {
      void act({
        environmentId,
        input: { threadId, action: { subtype: "ui_pane_show", id: active.paneId } },
      });
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Hears the person close or choose a pane tab, which the panel store owns.
  useEffect(() => {
    const key = scopedThreadKey(threadRef);
    let previous = useRightPanelStore.getState().byThreadKey[key];
    return useRightPanelStore.subscribe((state) => {
      const next = state.byThreadKey[key];
      if (next === previous) return;
      previous = next;
      onPanelChange(selectThreadRightPanelState(state.byThreadKey, threadRef));
    });
  }, [threadRef]);
  return null;
}

/** One mod pane's body in the right panel. */
export function ModPanePanel(props: { readonly surface: ModPaneSurface }) {
  const { surface } = props;
  const gt = useGT();
  const thread = useModUiThread();
  const act = useAtomCommand(modUiEnvironment.act, { reportFailure: false });
  const invalidation = useInstanceInvalidation(thread === null ? null : thread.view, {
    component: "Pane",
    instanceId: surface.paneId,
  });
  const [isPainted, setPainted] = useState(false);
  if (thread === null) return null;
  const { environmentId, threadId, view } = thread;
  const pane = view.panes.panes.find((entry) => entry.id === surface.paneId);
  if (pane === undefined) return null;
  const isFocused = view.panes.focusedId === pane.id;
  const focus = view.focus;
  const scroll = view.scroll;
  const send = (
    action:
      | { readonly subtype: "ui_pane_focus"; readonly id: string | null }
      | { readonly subtype: "ui_close"; readonly id: string },
  ) => void act({ environmentId, input: { threadId, action } });
  return (
    <div
      data-mod-pane={surface.id}
      className="relative h-full w-full"
      style={
        pane.backgroundColor === "transparent" ? undefined : { background: "var(--background)" }
      }
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        // Escape closes a pane that asks for it; otherwise focus goes back to the prompt.
        if (pane.closeOnEscape === true) send({ subtype: "ui_close", id: pane.id });
        else {
          const prompt = document.querySelector<HTMLElement>(
            '[data-chat-input-container] [contenteditable="true"]',
          );
          prompt?.focus();
        }
      }}
    >
      <ModSurface
        environmentId={environmentId}
        threadId={threadId}
        component="Pane"
        instanceId={pane.id}
        propsOf={(metrics) => ({
          title: pane.title,
          isFocused,
          bodyColumns: metrics.bodyColumns,
          // Desktop draws roster panes in its side dock (`placement:"dock"`); T3 has no rail.
          placement: "dock",
          scroll: { offset: metrics.offset, bodyRows: metrics.bodyRows },
          view: {},
        })}
        surfaceCss=""
        invalidation={invalidation}
        cwd={thread.cwd}
        className="h-full w-full overflow-y-auto overflow-x-hidden p-4 outline-none [contain:paint]"
        reportsScrollAndFocus
        onDrawnChange={setPainted}
        onHeldChange={(isHeld) => send({ subtype: "ui_pane_focus", id: isHeld ? pane.id : null })}
        {...(focus !== null && focus.component === "Pane" && focus.instanceId === pane.id
          ? { focusRequest: focus }
          : {})}
        {...(scroll !== null && scroll.component === "Pane" && scroll.instanceId === pane.id
          ? { scrollRequest: scroll }
          : {})}
      />
      {isPainted ? null : (
        <div
          role="status"
          className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-center"
        >
          <p className="text-sm">{gt`Nothing to show yet`}</p>
          <p className="text-muted-foreground text-xs">
            {gt`${{ plugin: pane.plugin }} has not drawn in this pane`}
          </p>
        </div>
      )}
    </div>
  );
}
