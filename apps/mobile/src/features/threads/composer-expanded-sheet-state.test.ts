import { expect, it } from "vite-plus/test";

import {
  closeExpandedSheet,
  expandExpandedSheet,
  expandedSheetAfterClose,
  syncExpandedSheet,
  type ExpandedSheetState,
} from "./composer-expanded-sheet-state";

const FIRST = "environment:first";
const SECOND = "environment:second";
const closed: ExpandedSheetState = {
  open: false,
  mounted: false,
  session: 0,
  draftKey: FIRST,
  afterClose: null,
  focusInline: false,
};

it("sends from the sheet once it has closed on the same draft", () => {
  const sending = closeExpandedSheet(expandExpandedSheet(closed, FIRST), {
    kind: "send",
    draftKey: FIRST,
    followUp: "queue",
  });
  expect(sending.open).toBe(false);
  // The native sheet is still animating away, so the inline editor stays unmounted.
  expect(sending.mounted).toBe(true);
  expect(expandedSheetAfterClose(sending, FIRST)).toEqual({
    kind: "send",
    draftKey: FIRST,
    followUp: "queue",
  });
});

it("drops a send from the sheet when the thread changes before the sheet closes", () => {
  const sending = closeExpandedSheet(expandExpandedSheet(closed, FIRST), {
    kind: "send",
    draftKey: FIRST,
    followUp: undefined,
  });
  expect(
    expandedSheetAfterClose(
      syncExpandedSheet(sending, { draftKey: SECOND, hidden: false }),
      SECOND,
    ),
  ).toBeNull();

  const switched = syncExpandedSheet(expandExpandedSheet(closed, FIRST), {
    draftKey: SECOND,
    hidden: false,
  });
  expect(switched.open).toBe(false);
  expect(expandedSheetAfterClose(switched, SECOND)).toBeNull();
});
