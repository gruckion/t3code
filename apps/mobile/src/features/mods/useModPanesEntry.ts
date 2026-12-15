import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigation } from "@react-navigation/native";
import { useEffect, useEffectEvent, useRef } from "react";

import { modUiEnvironment } from "../../state/modUi";
import { useEnvironmentQuery } from "../../state/query";

/**
 * The thread header's way into its mod panes: how many are open, and a sheet that opens itself
 * when a mod asks for one to take focus (desktop reveals that pane beside the chat).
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

  // `undefined` until the first roster: a request already standing when the thread opens is old.
  const seenRequest = useRef<string | null | undefined>(undefined);
  const requested = roster === null ? undefined : roster.focusRequestedId;
  const reveal = useEffectEvent((id: string | null | undefined) => {
    if (id === undefined) return;
    const isNew = id !== null && seenRequest.current !== undefined && id !== seenRequest.current;
    seenRequest.current = id;
    if (isNew) open(id);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Presents the pane sheet when the CLI pushes a new focus request.
  useEffect(() => reveal(requested), [requested]);

  return { count, open };
}
