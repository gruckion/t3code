import { environmentCatalog } from "../../connection/catalog";
import { checkProtectedDataAvailable } from "../../lib/protectedData";
import { appAtomRegistry } from "../../state/atom-registry";
import {
  currentWorkspaceSelections,
  hydrateWorkspaceSelections,
  workspaceSelectionCheck,
} from "../layout/workspace/workspace-selection-store";
import {
  receiveSiriRequests,
  savedThreadReader,
  siriCallTarget,
  type SiriCallModule,
} from "./siriCallTarget";
import { callAudio } from "./voiceAudioRoute";

export type { SiriCallModule };

const target = siriCallTarget({
  environmentId: process.env.EXPO_PUBLIC_MINE_CALLBACK_ENVIRONMENT_ID,
  lastThread: () => currentWorkspaceSelections().threads,
  exists: (thread) => workspaceSelectionCheck.thread(thread),
  publish: (threadId) => void callAudio?.setSiriCallThread?.(threadId).catch(() => {}),
});

/** Call after the workspace selections change. */
export const syncSiriCallThread = target.sync;

export function receiveSiriCalls(
  native: SiriCallModule | null,
  request: (threadId: string, id: string, direct: boolean) => Promise<boolean>,
) {
  const readThread = savedThreadReader({
    hydrated: hydrateWorkspaceSelections().then(target.sync),
    readable: checkProtectedDataAvailable,
    current: target.current,
  });
  // Forgets the chat when its Mac is unpaired.
  const unsubscribe = appAtomRegistry.subscribe(environmentCatalog.catalogValueAtom, target.sync);
  const stop = receiveSiriRequests(native, readThread, request);
  return () => {
    stop();
    unsubscribe();
  };
}
