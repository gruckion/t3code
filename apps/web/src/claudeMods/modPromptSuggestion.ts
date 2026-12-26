import {
  modPromptSuggestionOf,
  subscribeModPromptSuggestions,
} from "@t3tools/client-runtime/state/mod-ui-tree";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useSyncExternalStore } from "react";

export function useModPromptSuggestion(threadRef: ScopedThreadRef | null): string | null {
  return useSyncExternalStore(subscribeModPromptSuggestions, () =>
    modPromptSuggestionOf(threadRef),
  );
}
