import type { ActiveTurnComposerAction } from "@t3tools/client-runtime/state/composer-dispatch";

export type AfterClose =
  | { readonly kind: "minimize" }
  | { readonly kind: "navigate"; readonly navigate: () => void }
  | {
      readonly kind: "send";
      readonly draftKey: string;
      readonly followUp: ActiveTurnComposerAction | undefined;
    };

export interface ExpandedSheetState {
  readonly open: boolean;
  /** Stays true until the sheet has finished closing, so only one editor holds the draft. */
  readonly mounted: boolean;
  readonly session: number;
  readonly draftKey: string;
  readonly afterClose: AfterClose | null;
  readonly focusInline: boolean;
}

export function expandExpandedSheet(
  state: ExpandedSheetState,
  draftKey: string,
): ExpandedSheetState {
  return {
    open: true,
    mounted: true,
    session: state.session + 1,
    draftKey,
    afterClose: null,
    focusInline: false,
  };
}

export function closeExpandedSheet(
  state: ExpandedSheetState,
  afterClose: AfterClose | null,
): ExpandedSheetState {
  return state.open ? { ...state, open: false, afterClose } : state;
}

/** The sheet edits one draft; another thread's composer, or a hidden one, closes it untouched. */
export function syncExpandedSheet(
  state: ExpandedSheetState,
  composer: { readonly draftKey: string; readonly hidden: boolean },
): ExpandedSheetState {
  return state.open && (composer.hidden || state.draftKey !== composer.draftKey)
    ? closeExpandedSheet(state, null)
    : state;
}

/** What runs once the sheet has closed: a send still waiting on the draft the composer shows. */
export function expandedSheetAfterClose(state: ExpandedSheetState, draftKey: string) {
  const afterClose = state.afterClose;
  if (afterClose?.kind === "send" && afterClose.draftKey !== draftKey) return null;
  return afterClose;
}
