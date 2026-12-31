// oxlint-disable effecttsgo/global-timers -- WebRTC callbacks run outside an Effect runtime.
import { parseScopedThreadKey } from "../environment/scoped.ts";
import { createVoiceTranscript } from "./transcript.ts";
import type { LiveVoiceSession, LiveVoiceSnapshot, LiveVoiceThread } from "./session.ts";

type Peer = {
  offer: string;
  answer: (sdp: string) => Promise<void>;
  mute: (muted: boolean) => void;
  close: () => void;
};

export type VoiceEvents = {
  connected: () => void;
  disconnected: () => void;
  data: (data: unknown) => void;
  audio?: (metrics: Record<string, number>) => void;
};

export type VoiceDelivery =
  | "submitted"
  | "started"
  | "steered"
  | { queuedRunId: string }
  | "failed";
export type SendVoiceMessage = (text: string, messageId?: string) => Promise<VoiceDelivery>;

export function createRealtimeSession(input: {
  threadKey: string;
  connect: (events: VoiceEvents, signal: AbortSignal) => Promise<Peer>;
  url: () => Promise<string>;
  send: SendVoiceMessage;
  level?: (level: number) => void;
}): LiveVoiceSession {
  const transcript = createVoiceTranscript(input.threadKey);
  let snapshot: LiveVoiceSnapshot = {
    state: "off",
    muted: false,
    transcript: { committed: "", tentative: "" },
    error: null,
    interrupted: new Map(),
  };
  const listeners = new Set<() => void>();
  const owner = new AbortController();
  const { signal } = owner;
  let thread: LiveVoiceThread = { running: false, replies: [] };
  let peer: Peer | undefined;
  let companion = false;
  let socket: WebSocket | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let silence: ReturnType<typeof setTimeout> | undefined;
  const publish = (change: Partial<LiveVoiceSnapshot>) => {
    snapshot = { ...snapshot, ...change };
    for (const listener of listeners) listener();
  };
  const save = (turn: NonNullable<ReturnType<typeof transcript.receive>>) => {
    if (companion && socket?.readyState === 1) {
      const { id, role, text, createdAt, interrupted } = turn;
      socket.send(
        JSON.stringify({ type: "turn", id, role, text: text.slice(-6000), createdAt, interrupted }),
      );
    }
  };
  const stop = (error: string | null = null) => {
    if (signal.aborted) return;
    owner.abort();
    transcript.finish().forEach(save);
    clearTimeout(timeout);
    clearTimeout(silence);
    clearInterval(heartbeat);
    socket?.close();
    peer?.close();
    input.level?.(0);
    publish({ state: "off", muted: false, error });
  };
  const disconnect = () => stop("Voice disconnected. Start another conversation to reconnect.");
  const events: VoiceEvents = {
    connected() {
      if (signal.aborted) return;
      clearTimeout(timeout);
      publish({ state: "listening" });
    },
    disconnected: disconnect,
    audio(metrics) {
      if (!signal.aborted && companion && socket?.readyState === 1)
        socket.send(JSON.stringify({ type: "audio", metrics }));
    },
    data(data) {
      if (signal.aborted || typeof data !== "string") return;
      let event;
      try {
        event = JSON.parse(data);
      } catch {
        return;
      }
      const final = transcript.receive(event);
      if (final) save(final);
      if (event?.type === "delegation.created") publish({ investigating: true });
      if (event?.type === "delegation.context.appended" || event?.type === "delegation.cancelled")
        publish({ investigating: false });
      if (event?.type === "session.started") events.connected();
      if (event?.type === "output_transcript.added" || event?.type === "input_transcript.added") {
        const speaking = event.type === "output_transcript.added";
        input.level?.(snapshot.muted ? 0 : 0.65);
        if (!snapshot.muted) publish({ state: speaking ? "speaking" : "listening" });
        clearTimeout(silence);
        silence = setTimeout(() => {
          input.level?.(0);
          if (!signal.aborted) publish({ state: "listening" });
        }, 950);
      }
    },
  };
  const received = new Set<string>();
  async function receive(data: string) {
    if (signal.aborted) return;
    const msg = JSON.parse(data);
    if (msg.type === "error") return stop(String(msg.message));
    if (
      parseScopedThreadKey(input.threadKey) &&
      ((msg.type === "history" && msg.protocol !== 2) || (msg.type === "answer" && !companion))
    ) {
      return stop("Update T3 Code on the host to use live voice with conversation history.");
    }
    if (msg.type === "history" && Array.isArray(msg.items)) {
      companion = true;
      return transcript.restore(msg.items);
    }
    if (msg.type === "investigating") return publish({ investigating: msg.active === true });
    if (msg.type === "answer") return peer?.answer(msg.sdp);
    if (msg.type !== "tool" || typeof msg.callId !== "string" || received.has(msg.callId)) return;
    received.add(msg.callId);
    let ok = false;
    let queuedRunId: string | undefined;
    let text = "Unsupported request.";
    if (msg.tool === "current_thread") {
      ok = true;
      text = JSON.stringify({
        running: thread.running,
        latestReply: thread.replies.at(-1)?.markdown.slice(-6000),
      });
    } else if (
      msg.tool === "send_to_agent" &&
      typeof msg.message === "string" &&
      msg.message.trim() &&
      msg.message.length <= 8000
    ) {
      try {
        const receipt = await input.send(msg.message, msg.messageId);
        const delivery = typeof receipt === "string" ? receipt : "queued";
        if (typeof receipt !== "string") queuedRunId = receipt.queuedRunId;
        ok = delivery !== "failed";
        text = {
          started: "The coding agent started a new turn with the message.",
          steered: "T3 steered the active coding turn with this message.",
          queued: "Queued for a later turn. The active agent has not received it yet.",
          submitted: "Submitted to T3. Delivery to the coding agent is not confirmed.",
          failed: "The coding turn failed or was cancelled. Check the thread.",
        }[delivery];
      } catch {
        text = "Could not confirm delivery. Check the thread before retrying.";
      }
    }
    if (!signal.aborted)
      socket?.send(JSON.stringify({ type: "result", callId: msg.callId, ok, text, queuedRunId }));
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async start(initial) {
      thread = initial;
      publish({ state: "preparing" });
      timeout = setTimeout(() => stop("Voice connection timed out."), 30000);
      try {
        const connection = await input.connect(events, signal);
        if (signal.aborted) {
          connection.close();
          return;
        }
        peer = connection;
        peer.mute(snapshot.muted);
        const url = new URL(await input.url());
        if (signal.aborted) return;
        url.searchParams.set("mode", "conversation");
        const ref = parseScopedThreadKey(input.threadKey);
        if (ref) url.searchParams.set("threadId", ref.threadId);
        const ws = new WebSocket(url.toString());
        socket = ws;
        ws.onopen = () => {
          if (signal.aborted) {
            ws.close();
            return;
          }
          ws.send(JSON.stringify({ type: "offer", sdp: connection.offer }));
          heartbeat = setInterval(() => {
            if (ws.readyState === 1) ws.send('{"type":"ping"}');
          }, 10000);
        };
        ws.onmessage = (e) => {
          void receive(e.data).catch(disconnect);
        };
        ws.onerror = ws.onclose = disconnect;
      } catch (e) {
        stop(e instanceof Error ? e.message : "Could not start voice.");
      }
    },
    stop: () => stop(),
    setMuted(muted) {
      peer?.mute(muted);
      publish({ muted, state: snapshot.state === "preparing" ? "preparing" : "listening" });
    },
    updateThread(next) {
      thread = next;
    },
  };
}
