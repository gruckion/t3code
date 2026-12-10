import type { ModUiThreadView } from "@t3tools/client-runtime/state/mod-ui";
import { useState } from "react";

/**
 * Counts the mod's invalidations that name `instanceId`, or name no instance, so a surface
 * re-asks only for its own.
 */
export function useInstanceInvalidation(view: ModUiThreadView | null, instanceId: string): number {
  const [seen, setSeen] = useState({ seq: 0, relevant: 0 });
  const invalidation = view === null ? null : view.invalidation;
  if (invalidation !== null && invalidation.seq !== seen.seq) {
    const isOurs =
      invalidation.instances === undefined || invalidation.instances.includes(instanceId);
    setSeen({ seq: invalidation.seq, relevant: isOurs ? invalidation.seq : seen.relevant });
  }
  return seen.relevant;
}
