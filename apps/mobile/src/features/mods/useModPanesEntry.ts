import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigation } from "@react-navigation/native";
import { useEffect, useEffectEvent, useRef } from "react";

import { modUiEnvironment } from "../../state/modUi";
import { useEnvironmentQuery } from "../../state/query";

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
  const count = roster === null ? 0 : roster.panes.length;
  const open = (paneId?: string) => {
    if (threadRef === null) return;
    navigation.navigate("ThreadModPanes", {
      environmentId: threadRef.environmentId,
      threadId: threadRef.threadId,
      ...(paneId === undefined ? {} : { paneId }),
    });
  };

  // Desktop reveals a pane when it opens or asks for focus; a phone presents the sheet then.
  // Nothing is seen until the first roster: what stands when the thread opens is old.
  const seen = useRef<{
    readonly ids: ReadonlySet<string>;
    readonly request: string | null;
  } | null>(null);
  const reveal = useEffectEvent((_rosterKey: string) => {
    if (roster === null) return;
    const before = seen.current;
    seen.current = {
      ids: new Set(roster.panes.map((pane) => pane.id)),
      request: roster.focusRequestedId,
    };
    if (before === null) return;
    const requested = roster.focusRequestedId;
    if (requested !== null && requested !== before.request) return open(requested);
    const opened = roster.panes.find((pane) => !before.ids.has(pane.id));
    if (opened !== undefined) open(opened.id);
  });
  const rosterKey = roster === null ? "" : JSON.stringify(roster);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Presents the pane sheet when the CLI opens a pane or asks for one's focus.
  useEffect(() => reveal(rosterKey), [rosterKey]);

  return { count, open };
}
