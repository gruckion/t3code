// Mine's private HTTPS feed stays up across an Electron restart. A ready notice
// without a matching observed departure must never create an incoming call.
type Notice = {
  id: string;
  version: string;
  environmentId: string;
  state: "restarting" | "ready";
  expiresAt: number;
};
export type SubscribeRestart = (ready: () => void) => () => void;

export function listenForMineRestart(
  manifest: string | undefined,
  environmentId: string,
  disconnect: (subscribe: SubscribeRestart) => void,
) {
  if (!manifest || !/^https:\/\/[a-z0-9.-]+\.ts\.net:\d+\/updates\/manifest$/.test(manifest))
    return;
  const url = manifest.replace(/manifest$/, "restart");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request: AbortController | undefined;
  let stopped = false;
  let waiting: Notice | undefined;
  let ring: (() => void) | undefined;
  function close() {
    stopped = true;
    clearTimeout(timer);
    request?.abort();
  }
  async function poll() {
    if (stopped) return;
    if (waiting && waiting.expiresAt <= Date.now()) return close();
    const controller = new AbortController();
    request = controller;
    const timeout = setTimeout(() => controller.abort(), 3500);
    try {
      const reply = await fetch(url, { signal: controller.signal, redirect: "error" });
      if (reply.status !== 200) return;
      const event: Notice = await reply.json();
      if (
        stopped ||
        controller.signal.aborted ||
        event.environmentId !== environmentId ||
        !event.id ||
        !event.version ||
        !Number.isFinite(event.expiresAt) ||
        event.expiresAt <= Date.now() ||
        event.expiresAt > Date.now() + 360_000
      )
        return;
      if (!waiting && event.state === "restarting") {
        waiting = event;
        disconnect((ready) => {
          ring = ready;
          return close;
        });
      } else if (
        waiting &&
        event.state === "ready" &&
        event.id === waiting.id &&
        event.version === waiting.version
      ) {
        close();
        ring?.();
      }
    } catch {
      // A network failure says nothing about the host's restart state.
    } finally {
      clearTimeout(timeout);
      if (!stopped) timer = setTimeout(poll, waiting ? 1000 : 3000);
    }
  }
  void poll();
  return () => {
    if (!ring) close();
  };
}
