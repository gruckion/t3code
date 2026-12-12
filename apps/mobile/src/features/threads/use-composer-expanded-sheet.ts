import { useFocusEffect } from "@react-navigation/native";
import type { ActiveTurnComposerAction } from "@t3tools/client-runtime/state/composer-dispatch";
import { useCallback, useState } from "react";

import {
  closeExpandedSheet,
  expandExpandedSheet,
  expandedSheetAfterClose,
  syncExpandedSheet,
  type ExpandedSheetState,
} from "./composer-expanded-sheet-state";

/**
 * Presents the composer's draft in a full-height sheet. Anything that runs after the sheet
 * closes waits for its dismissal: a route or send started while it is still on screen would
 * race the native animation.
 */
export function useComposerExpandedSheet(options: {
  readonly draftKey: string;
  readonly hidden: boolean;
  readonly onSend: (followUp: ActiveTurnComposerAction | undefined) => void;
}) {
  const [state, setState] = useState<ExpandedSheetState>(() => ({
    open: false,
    mounted: false,
    session: 0,
    draftKey: options.draftKey,
    afterClose: null,
    focusInline: false,
  }));
  const synced = syncExpandedSheet(state, options);
  if (synced !== state) setState(synced);
  useFocusEffect(
    useCallback(() => () => setState((current) => closeExpandedSheet(current, null)), []),
  );

  return {
    open: state.open,
    mounted: state.mounted,
    session: state.session,
    /** The inline editor takes focus back as it remounts after Minimize. */
    focusInline: state.focusInline,
    expand: () => setState((current) => expandExpandedSheet(current, options.draftKey)),
    close: () => setState((current) => closeExpandedSheet(current, null)),
    minimize: () => setState((current) => closeExpandedSheet(current, { kind: "minimize" })),
    closeThenNavigate: (navigate: () => void) =>
      setState((current) => closeExpandedSheet(current, { kind: "navigate", navigate })),
    send: (followUp: ActiveTurnComposerAction | undefined) =>
      setState((current) =>
        closeExpandedSheet(current, { kind: "send", draftKey: options.draftKey, followUp }),
      ),
    onDismiss: () => {
      const afterClose = expandedSheetAfterClose(state, options.draftKey);
      setState((current) => ({
        ...current,
        mounted: false,
        afterClose: null,
        focusInline: afterClose?.kind === "minimize",
      }));
      if (afterClose?.kind === "navigate") afterClose.navigate();
      if (afterClose?.kind === "send") options.onSend(afterClose.followUp);
    },
    onNativeDismiss: () =>
      setState((current) => ({ ...current, open: false, mounted: false, afterClose: null })),
    onInlineFocus: () => {
      if (state.focusInline) setState((current) => ({ ...current, focusInline: false }));
    },
  };
}
