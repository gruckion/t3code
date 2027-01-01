import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ModUiPane } from "@t3tools/contracts/modUi";
import { useNavigation } from "@react-navigation/native";
import { useEffect, useEffectEvent, useRef } from "react";

import { modUiEnvironment } from "../../state/modUi";
import { useEnvironmentQuery } from "../../state/query";

/** A pane opened `placement: "widget"`: a pill above the composer rather than a header pane. */
export const isWidgetPane = (pane: ModUiPane) => pane.placement === "widget";

/**
 * The thread header's way into its mod panes: how many are open, and the sheet that shows them.
 */
export function useModPanesEntry(threadRef: ScopedThreadRef | null) {
  const navigation = useNavigation();
  const view = useEnvironmentQuery(
    threadRef === null
      ? null
      : modUiEnvironment.view({
          environmentId: threadRef.environmentId,
          input: { threadId: threadRef.threadId },
        }),
  ).data;
  const roster = view === null || !view.serving ? null : view.panes;
  const docked = roster === null ? [] : roster.panes.filter((pane) => !isWidgetPane(pane));
  const count = docked.length;
  const open = (paneId?: string) => {
    if (threadRef === null) return;
    const target = paneId === undefined ? docked[0]?.id : paneId;
    navigation.navigate("ThreadModPanes", {
      environmentId: threadRef.environmentId,
      threadId: threadRef.threadId,
      ...(target === undefined ? {} : { paneId: target }),
    });
  };

  // Desktop reveals a pane when it opens or asks for focus; a phone presents the sheet then.
  // A widget only shows its pill: Desktop floats it without taking the person's attention.
  // Nothing is seen until the first roster: what stands when the thread opens is old.
  const seen = useRef<{
    readonly ids: ReadonlySet<string>;
    readonly request: string | null;
  } | null>(null);
  const reveal = useEffectEvent((_rosterKey: string) => {
    if (roster === null) return;
    const before = seen.current;
    seen.current = {
      ids: new Set(docked.map((pane) => pane.id)),
      request: roster.focusRequestedId,
    };
    if (before === null) return;
    const requested = roster.focusRequestedId;
    const isNewRequest =
      requested !== null &&
      requested !== before.request &&
      docked.some((pane) => pane.id === requested);
    if (isNewRequest) return open(requested);
    const opened = docked.find((pane) => !before.ids.has(pane.id));
    if (opened !== undefined) open(opened.id);
  });
  const rosterKey = roster === null ? "" : JSON.stringify(roster);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Presents the pane sheet when the CLI opens a pane or asks for one's focus.
  useEffect(() => reveal(rosterKey), [rosterKey]);

  return { count, open };
}
