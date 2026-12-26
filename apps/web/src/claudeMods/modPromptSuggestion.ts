import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useSyncExternalStore } from "react";

/**
 * The prompt a mod proposed with `$.prompt.suggest`, per thread. Desktop puts it where the
 * CLI's own prompt suggestion goes (c95e4d2cf `Vr`): ghost text in the empty composer, until
 * the person dismisses it or the next turn starts.
 */
let suggestions: ReadonlyMap<string, string> = new Map();
const listeners = new Set<() => void>();
const publish = (next: ReadonlyMap<string, string>) => {
  suggestions = next;
  for (const listener of listeners) listener();
};

export function suggestModPrompt(threadRef: ScopedThreadRef, text: string) {
  publish(new Map(suggestions).set(scopedThreadKey(threadRef), text));
}

export function clearModPromptSuggestion(threadRef: ScopedThreadRef) {
  const key = scopedThreadKey(threadRef);
  if (!suggestions.has(key)) return;
  const next = new Map(suggestions);
  next.delete(key);
  publish(next);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useModPromptSuggestion(threadRef: ScopedThreadRef | null): string | null {
  return useSyncExternalStore(subscribe, () => {
    const text = threadRef === null ? undefined : suggestions.get(scopedThreadKey(threadRef));
    return text === undefined ? null : text;
  });
}
