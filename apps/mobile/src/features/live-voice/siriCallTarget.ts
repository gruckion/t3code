type Thread = { readonly environmentId: string; readonly threadId: string };
type SiriCallRequest = {
  readonly id: string;
  /** Empty when native has no saved chat, such as on the first Siri call. */
  readonly threadId: string;
  /** Native can start the call itself. Older native builds only ask the server to ring. */
  readonly direct?: string;
};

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

/** Siri calls the last opened chat of the paired Mac. Chats of other machines do not replace it. */
export function siriCallTarget(input: {
  /** The paired Mac. Without one, Siri has nothing to call. */
  readonly environmentId: string | undefined;
  /** The chat last shown on any machine. */
  readonly lastThread: () => Thread | undefined;
  /** False once the chat or its machine is removed. */
  readonly exists: (thread: Thread) => boolean;
  /** Native keeps the chat for calls on a locked phone. */
  readonly publish: (threadId: string) => void;
}) {
  const { environmentId } = input;
  let published = "";
  const current = () => {
    const thread = input.lastThread();
    return thread && thread.environmentId === environmentId && input.exists(thread)
      ? thread.threadId
      : undefined;
  };
  return {
    current,
    sync() {
      if (!environmentId) return;
      const gone = published !== "" && !input.exists({ environmentId, threadId: published });
      const next = current() ?? (gone ? "" : published);
      if (next === published) return;
      published = next;
      input.publish(next);
    },
  };
}

/** Reads the saved chat. A locked start cannot load it, so this answers now, not after an unlock. */
export function savedThreadReader(input: {
  readonly hydrated: Promise<void>;
  /** False while the locked phone keeps the saved chats unreadable. */
  readonly readable: () => Promise<boolean>;
  readonly current: () => string | undefined;
}) {
  let loaded = false;
  const hydrated = input.hydrated.then(() => {
    loaded = true;
  });
  return async () => {
    // Once loaded, the chat stays known when the phone locks again.
    if (!loaded && !(await input.readable())) return undefined;
    await hydrated;
    return input.current();
  };
}

/** Gives each Siri request to `request` once, with the chat to call. */
export function receiveSiriRequests(
  native: SiriCallModule | null,
  /** Reads the saved chat, for a request without one. */
  restoreThread: () => Promise<string | undefined>,
  request: (threadId: string, id: string, direct: boolean) => Promise<boolean>,
) {
  if (!native?.getPendingSiriCall || !native.finishSiriCall) return () => {};
  let disposed = false;
  const handled = new Set<string>();
  const start = async ({ id, threadId, direct }: SiriCallRequest) => {
    const target = threadId || (await restoreThread());
    // Siri may have given up or asked again while the saved chat was read.
    if (!threadId && (await native.getPendingSiriCall?.())?.id !== id) return false;
    return !!target && !disposed && request(target, id, direct === "1");
  };
  const handle = async (call: SiriCallRequest) => {
    if (disposed || handled.has(call.id)) return;
    handled.add(call.id);
    const accepted = await start(call).catch(() => false);
    // Native ignores this for a request it already finished.
    await native.finishSiriCall?.(call.id, accepted).catch(() => {});
  };
  const listener = native.addListener("siriCallRequested", (call) => void handle(call));
  void native
    .getPendingSiriCall()
    .then((call) => (call ? handle(call) : undefined))
    .catch(() => {});
  return () => {
    disposed = true;
    listener.remove();
  };
}
