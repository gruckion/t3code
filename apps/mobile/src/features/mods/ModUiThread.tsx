import type { ModUiThreadView } from "@t3tools/client-runtime/state/mod-ui";
import {
  createModHookedStore,
  invalidationNames,
  type ModHookedStore,
} from "@t3tools/client-runtime/state/mod-ui-tree";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { createContext, type ReactNode, use, useState, useSyncExternalStore } from "react";

import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { modUiEnvironment } from "../../state/modUi";
import { useEnvironmentQuery } from "../../state/query";
import { type ModTokens, modTokensOf } from "./modStyles";

export interface ModUiThread {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly cwd: string | null;
  readonly view: ModUiThreadView;
  readonly hooked: ModHookedStore;
}

const ModUiThreadContext = createContext<ModUiThread | null>(null);

/** The open thread's mod UI while its Claude CLI serves it; null elsewhere. */
export function useModUiThread(): ModUiThread | null {
  return use(ModUiThreadContext);
}

const noHook = () => undefined;
const noSubscribe = () => () => undefined;
/** Whether a mod hooks `component`, as the answers since its last invalidation said. */
export function useHookedFor(
  thread: ModUiThread | null,
  component: string,
  seq: number,
): boolean | undefined {
  return useSyncExternalStore(
    thread === null ? noSubscribe : thread.hooked.subscribe,
    thread === null ? noHook : () => thread.hooked.hookedFor(component, seq),
  );
}

/**
 * The last invalidation that named `site`, or named no site at all; `null` hears only those.
 */
export function useInstanceInvalidation(
  view: Pick<ModUiThreadView, "invalidation"> | null,
  site: { readonly component: string; readonly instanceId?: string } | null,
): number {
  const invalidation = view === null ? null : view.invalidation;
  const [seen, setSeen] = useState({ seq: 0, relevant: 0 });
  if (invalidation !== null && invalidation.seq !== seen.seq) {
    setSeen({
      seq: invalidation.seq,
      relevant: invalidationNames(invalidation, site) ? invalidation.seq : seen.relevant,
    });
  }
  return seen.relevant;
}

/** Desktop's tokens over the app's palette, in the appearance on screen. */
export function useModTokens(): ModTokens {
  const { themeVariables, themeAppearance, fontFamilies, monoFontFamily } =
    useAppearancePreferences();
  return modTokensOf(themeVariables, themeAppearance === "dark", fontFamilies, monoFontFamily);
}

/** Lets every mod site in a Claude thread's screen reach its mod UI. */
export function ModUiThreadProvider(props: {
  readonly threadRef: ScopedThreadRef | null;
  readonly cwd: string | null;
  readonly children: ReactNode;
}) {
  const { threadRef } = props;
  if (threadRef === null) return props.children;
  return (
    <ServingThread
      key={`${threadRef.environmentId}:${threadRef.threadId}`}
      threadRef={threadRef}
      cwd={props.cwd}
    >
      {props.children}
    </ServingThread>
  );
}

function ServingThread(props: {
  readonly threadRef: ScopedThreadRef;
  readonly cwd: string | null;
  readonly children: ReactNode;
}) {
  const { environmentId, threadId } = props.threadRef;
  const view = useEnvironmentQuery(
    modUiEnvironment.view({ environmentId, input: { threadId } }),
  ).data;
  const [hooked] = useState(() => createModHookedStore(Date.now));
  const thread =
    view === null || !view.serving
      ? null
      : { environmentId, threadId, cwd: props.cwd, view, hooked };
  return <ModUiThreadContext value={thread}>{props.children}</ModUiThreadContext>;
}
