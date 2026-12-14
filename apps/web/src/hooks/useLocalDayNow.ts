import { startOfLocalDay } from "@t3tools/client-runtime/thread-list-view";
import { useState } from "react";

import { useDeadlinePassed } from "./useDeadline";

/** `Date.now()` re-read once each local midnight, for views that only care which day it is. */
export function useLocalDayNow(): number {
  // Read inside the initializer and updater: the compiler caches a bare `Date.now()` in render.
  const [nowMs, setNowMs] = useState(() => Date.now());
  const today = new Date(startOfLocalDay(nowMs));
  const passed = useDeadlinePassed(
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1).getTime(),
  );
  if (passed) setNowMs(() => Date.now());
  return nowMs;
}
