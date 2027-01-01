import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { callAudio } from "./voiceAudioRoute";

type SiriCallRequest = { readonly id: string; readonly threadId: string };

/** iOS only. Older native builds do not have it. */
export type SiriCallModule = {
  setSiriCallThread?(threadId: string): Promise<void>;
  getPendingSiriCall?(): Promise<SiriCallRequest | null>;
  finishSiriCall?(id: string, accepted: boolean): Promise<void>;
  addListener(
    event: "siriCallRequested",
    listener: (request: SiriCallRequest) => void,
  ): { remove(): void };
};

/** Siri calls the thread of the last Live Voice call. */
export function rememberSiriCallThread({ environmentId, threadId }: ScopedThreadRef) {
  if (environmentId !== process.env.EXPO_PUBLIC_MINE_CALLBACK_ENVIRONMENT_ID) return;
  void callAudio?.setSiriCallThread?.(threadId).catch(() => {});
}

/** Sends each Siri request to the server, which then rings this phone. */
export function receiveSiriCalls(
  native: SiriCallModule | null,
  request: (threadId: string) => Promise<boolean>,
) {
  if (!native?.getPendingSiriCall || !native.finishSiriCall) return () => {};
  const handled = new Set<string>();
  const handle = async ({ id, threadId }: SiriCallRequest) => {
    if (handled.has(id)) return;
    handled.add(id);
    const accepted = await request(threadId).catch(() => false);
    await native.finishSiriCall?.(id, accepted).catch(() => {});
  };
  const listener = native.addListener("siriCallRequested", (call) => void handle(call));
  void native
    .getPendingSiriCall()
    .then((call) => (call ? handle(call) : undefined))
    .catch(() => {});
  return () => listener.remove();
}
