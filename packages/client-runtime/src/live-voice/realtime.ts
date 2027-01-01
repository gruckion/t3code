// oxlint-disable effecttsgo/global-timers -- WebRTC callbacks run outside an Effect runtime.
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { parseScopedThreadKey } from "../environment/scoped.ts";
import { createOutputGate } from "./outputGate.ts";
import { hangUpCueWav, pickupCueWav, readyCueWav, thinkingCueWav } from "./thinkingCue.ts";
import {
  createVoiceTranscript,
  decodeVoiceActivity,
  restoreActivity,
  voiceMessages,
} from "./transcript.ts";
import type { LiveVoiceSession, LiveVoiceSnapshot, LiveVoiceThread } from "./session.ts";

type Peer = {
  offer: string;
  prepareReadyCue?: (wav: Uint8Array<ArrayBuffer>) => void;
  prepareHangUpCue?: (wav: Uint8Array<ArrayBuffer>) => void;
  answer: (sdp: string) => Promise<void>;
  mute: (muted: boolean) => void;
  silenceOutput: (silent: boolean) => void;
  playReadyCue: (wav: Uint8Array<ArrayBuffer>) => void;
  playThinkingCue: (wav: Uint8Array<ArrayBuffer>) => void;
  stopThinkingCue: () => void;
  /** Stops the microphone and speech at once. A cue, if given, may play on while media closes. */
  close: (hangUpCue?: Uint8Array<ArrayBuffer>) => void;
};

export type VoiceEvents = {
  onMutedSpeech?: () => void;
  connected: () => void;
  /** The call cannot continue. */
  disconnected: () => void;
  /** The network path was lost, and may still return, or has returned. */
  unstable?: (unstable: boolean) => void;
  data: (data: unknown) => void;
  audio?: (metrics: Record<string, number>) => void;
};

export type VoiceDelivery =
  | "submitted"
  | "started"
  | "steered"
  | { queuedRunId: string }
  | "failed";
export type SendVoiceMessage = (
  text: string,
  messageId?: string,
  mode?: "queue" | "steer" | "auto",
) => Promise<VoiceDelivery>;

// WebRTC often recovers from "disconnected" by itself. Keep the same call open this long.
const RECOVERY_MS = 10_000;

type CallbackContext = { reason: string; summary: string };

export function createRealtimeSession(input: {
  threadKey: string;
  connect: (events: VoiceEvents, signal: AbortSignal) => Promise<Peer>;
  url: () => Promise<string>;
  send: SendVoiceMessage;
  level?: (level: number) => void;
  onListening?: () => void;
  callback?: boolean;
  ringing?: boolean;
  onCallbackRequest?: () => boolean;
  voiceCallbacks?: boolean;
  transferFrom?: "iphone" | "mac";
  onCallbackScheduled?: () => void;
  callbackContext?: CallbackContext & { id?: string };
  callbackTiming?: Record<string, number>;
}): LiveVoiceSession & {
  notifyCallback: (context: CallbackContext & { id?: string }) => boolean;
} {
  const voiceCallbacks = input.voiceCallbacks || input.onCallbackScheduled || input.callbackContext;
  const callback = !!(input.callback || input.callbackContext);
  const cue = callback ? pickupCueWav() : readyCueWav();
  const hangUpCue = hangUpCueWav();
  const timing = callback ? (input.callbackTiming ?? {}) : undefined;
  const now = () => DateTime.toEpochMillis(DateTime.nowUnsafe());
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
  let reportDelegation = false;
  let reportRequests = false;
  let reportPlayback = false;
  const delegations = new Set<string>();
  let socket: WebSocket | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let silence: ReturnType<typeof setTimeout> | undefined;
  let recovery: ReturnType<typeof setTimeout> | undefined;
  const publish = (change: Partial<LiveVoiceSnapshot>) => {
    const wasInvestigating = snapshot.investigating;
    snapshot = { ...snapshot, ...change };
    if (wasInvestigating !== snapshot.investigating) updateCue();
    for (const listener of listeners) listener();
  };
  type Activity = NonNullable<LiveVoiceSnapshot["delegateActivity"]>[number];
  // WebRTC uses handoff IDs while provider activity travels on the host socket with turn IDs.
  const handoffs = new Map<string, string>();
  const pending = new Set<string>();
  let latest: string | undefined;
  const groupFor = (turn: unknown) =>
    typeof turn === "string" ? (handoffs.get(turn) ?? turn) : latest;
  const begin = (id: string) => {
    latest = id;
    pending.add(id);
    if (pending.size > 200) pending.delete(pending.values().next().value!);
  };
  const finish = (id?: string, joined: readonly string[] = []) => {
    const completedAt = DateTime.formatIso(DateTime.nowUnsafe());
    const done = new Set(id ? [id, ...joined] : pending);
    for (const group of done) pending.delete(group);
    if (!id || (latest && done.has(latest))) latest = Array.from(pending).at(-1);
    const delegateActivity = snapshot.delegateActivity?.map((item) =>
      !item.completedAt && (!id || (item.groupId && done.has(item.groupId)))
        ? { ...item, completedAt }
        : item,
    );
    if (delegateActivity) transcript.recordActivity(delegateActivity);
    publish({ investigating: pending.size > 0, ...(delegateActivity && { delegateActivity }) });
  };
  const record = (
    item: Activity,
    group = latest ?? item.id,
    anchor: Pick<Activity, "createdAt" | "afterMessageId"> = {},
  ) => {
    if (!item.text.trim()) return;
    const items = snapshot.delegateActivity?.slice() ?? [];
    const index = items.findIndex(
      (previous) => previous.id === item.id && previous.kind === item.kind,
    );
    const previous = items[index];
    if (previous) items[index] = { ...previous, ...item };
    else {
      const createdAt = DateTime.formatIso(DateTime.nowUnsafe());
      const afterMessageId = voiceMessages(input.threadKey).at(-1)?.id ?? null;
      items.push({ ...item, groupId: group, createdAt, afterMessageId, ...anchor });
    }
    const delegateActivity = items.slice(-200);
    transcript.recordActivity(delegateActivity);
    publish({ delegateActivity });
  };
  const save = (turn: NonNullable<ReturnType<typeof transcript.receive>>) => {
    if (companion && socket?.readyState === 1) {
      const { id, role, text, createdAt, interrupted } = turn;
      socket.send(
        JSON.stringify({ type: "turn", id, role, text: text.slice(-6000), createdAt, interrupted }),
      );
    }
  };
  // Finished replies whose audio may still be playing. Without playback events they stay
  // unreported, which the host treats as unconfirmed.
  const unplayed = new Set<string>();
  let inaudible = false;
  const settlePlayback = (played: boolean) => {
    if (reportPlayback && socket?.readyState === 1)
      for (const id of unplayed) socket.send(JSON.stringify({ type: "playback", id, played }));
    unplayed.clear();
  };
  // Hosts already save named counters, so a failure leaves a fixed code and no message text.
  const diagnose = (metrics: Record<string, number>) => {
    if (!signal.aborted && companion && socket?.readyState === 1)
      socket.send(JSON.stringify({ type: "audio", metrics }));
  };
  const stop = (error: string | null = null, callId?: string) => {
    if (signal.aborted) return;
    if (output.playing) settlePlayback(false);
    owner.abort();
    updateCue();

    clearTimeout(timeout);
    clearTimeout(silence);
    clearTimeout(recovery);
    clearInterval(heartbeat);
    try {
      transcript.finish().forEach(save);
    } finally {
      let ended = false;
      try {
        // Also for a dropped call, so the caller hears that nobody is there.
        peer?.close(connected && started ? hangUpCue : undefined);
        ended = !!peer;
      } catch {
        error = "Could not confirm that voice stopped.";
      }
      input.level?.(0);
      if (snapshot.investigating || snapshot.delegateActivity?.some((item) => !item.completedAt))
        finish();
      publish({
        state: "off",
        muted: false,
        mutedSpeechAt: undefined,
        assistantPlaying: false,
        error,
      });
      try {
        if (callId && socket?.readyState === 1)
          socket.send(JSON.stringify({ type: "result", callId, ok: ended, ended }));
      } finally {
        socket?.close();
      }
    }
  };
  const disconnect = () =>
    stop(
      connected && started
        ? "Voice disconnected. Start another conversation to reconnect."
        : "Could not connect voice. Try again.",
    );
  let connected = false;
  let started = false;
  let notified = false;
  function ready() {
    if (signal.aborted || !connected || !started || notified) return;
    clearTimeout(timeout);
    if (!snapshot.muted) notified = true;
    publish({ state: "listening" });
    updateCue();
    if (notified && !signal.aborted) {
      if (reportDelegation && socket?.readyState === 1)
        socket.send(
          JSON.stringify({
            type: "listening",
            callback: callback || undefined,
            reason: input.callbackContext?.reason,
            summary: input.callbackContext?.summary,
          }),
        );
      if (timing) diagnose({ ...timing, listeningAt: now() });
      else peer?.playReadyCue(cue);
      input.onListening?.();
    }
  }
  const output = createOutputGate((silent) => {
    updateCue();
    peer?.silenceOutput(silent);
    if (silent) {
      if (output.playing) settlePlayback(false);
      transcript.finish("assistant").forEach(save);
      clearTimeout(silence);
      input.level?.(0);
      if (started && connected) publish({ state: "listening" });
    }
  });
  // The UI's speaking indicator times out between words and is hidden while the mic is muted.
  // Keep the whole assistant turn quiet, then allow time for the remote audio buffer to drain.
  let assistantTurn: string | undefined;
  let cueTimer: ReturnType<typeof setTimeout> | undefined;
  let cueStarted = false;
  function updateCue(speech = false) {
    const enabled =
      !signal.aborted &&
      started &&
      connected &&
      snapshot.investigating &&
      !output.silent &&
      !output.playing &&
      assistantTurn === undefined;
    if (!enabled || speech) {
      clearTimeout(cueTimer);
      cueTimer = undefined;
      if (cueStarted) peer?.stopThinkingCue();
      cueStarted = false;
    }
    if (enabled && cueTimer === undefined) {
      const play = () => {
        cueTimer = setTimeout(play, 5000);
        cueStarted = true;
        peer?.playThinkingCue(thinkingCueWav());
      };
      cueTimer = setTimeout(play, 1400);
    }
  }
  const events: VoiceEvents = {
    connected() {
      if (signal.aborted) return;
      // On iOS this is after CallKit grants audio, even when the peer warmed while ringing.
      if (!connected && timing) {
        timing.pickupCueAt = now();
        peer?.playReadyCue(cue);
      }
      connected = true;
      ready();
    },
    disconnected: disconnect,
    unstable(unstable) {
      if (signal.aborted || unstable === (recovery !== undefined)) return;
      if (!unstable) {
        clearTimeout(recovery);
        recovery = undefined;
        return diagnose({ connectionRecovered: 1 });
      }
      if (output.playing) inaudible = true;
      diagnose({ connectionUnstable: 1 });
      recovery = setTimeout(() => {
        diagnose({ connectionLost: 1 });
        disconnect();
      }, RECOVERY_MS);
    },
    onMutedSpeech() {
      if (signal.aborted || !connected || !snapshot.muted) return;
      const now = DateTime.toEpochMillis(DateTime.nowUnsafe());
      if (snapshot.mutedSpeechAt === undefined || now - snapshot.mutedSpeechAt >= 2500) {
        publish({ mutedSpeechAt: now });
      }
    },
    audio(metrics) {
      if (output.playing && (metrics.speakerMuted || metrics.paused || metrics.error))
        inaudible = true;
      diagnose(metrics);
    },
    data(data) {
      if (signal.aborted || typeof data !== "string") return;
      let event;
      try {
        event = JSON.parse(data);
      } catch {
        return;
      }
      output.receive(event);
      const assistantPlaying = output.playing && !output.silent;
      if (assistantPlaying !== Boolean(snapshot.assistantPlaying)) publish({ assistantPlaying });
      if (event?.type === "turn.created" && event.turn?.role === "assistant") {
        assistantTurn = event.turn.id;
        // The next audio belongs to this turn, so it proves nothing about an earlier silent one.
        if (!output.playing) unplayed.clear();
      } else if (event?.type === "turn.done" && event.turn?.id === assistantTurn) {
        assistantTurn = undefined;
      }
      if (
        event?.type === "output_audio_buffer.started" ||
        event?.type === "output_audio_buffer.stopped" ||
        event?.type === "output_audio_buffer.cleared"
      ) {
        if (event.type === "output_audio_buffer.started") {
          inaudible = recovery !== undefined;
          if (timing && !timing.firstOutputAt && notified) {
            timing.firstOutputAt = now();
            diagnose({ firstOutputAt: timing.firstOutputAt });
          }
        } else settlePlayback(event.type === "output_audio_buffer.stopped" && !inaudible);
        if (event.type === "output_audio_buffer.cleared") {
          transcript.finish("assistant").forEach(save);
          assistantTurn = undefined;
        }
        updateCue();
      } else if (
        event?.type === "turn.created" ||
        event?.type === "turn.done" ||
        event?.type === "turn.delta" ||
        event?.type === "output_transcript.added" ||
        event?.type === "input_transcript.added"
      )
        updateCue(true);
      const final = transcript.receive(event, output.silent);
      if (final) save(final);
      if (final?.role === "assistant" && !final.interrupted) unplayed.add(final.id);
      if (event?.type === "delegation.created") {
        publish({ investigating: true });
        const item = event.item;
        if (typeof item?.id === "string" && Array.isArray(item.content)) {
          begin(item.id);
          if (reportDelegation) {
            // The app-server handoff_id is the WebRTC item ID, not its local handoff counter.
            delegations.add(item.id);
            if (delegations.size > 100) delegations.delete(delegations.keys().next().value!);
          }
          const parts: string[] = [];
          for (const part of item.content) {
            if (part?.type === "input_text" && typeof part.text === "string") parts.push(part.text);
          }
          record({ id: item.id, kind: "request", text: parts.join("\n") });
          const request = snapshot.delegateActivity?.find(
            (work) => work.kind === "request" && work.id === item.id,
          );
          // Hosts without this flag end the call on a message type they do not know.
          if (request && reportRequests && socket?.readyState === 1) {
            const { id, text, afterMessageId, createdAt } = request;
            socket.send(
              JSON.stringify({
                type: "delegation_request",
                id,
                text: text.slice(0, 6000),
                afterMessageId,
                createdAt,
              }),
            );
          }
        }
      }
      if (event?.type === "delegation.context.appended" || event?.type === "delegation.cancelled") {
        const id = event.delegation_item_id;
        const cancelled = event.type === "delegation.cancelled";
        if (delegations.has(id) && socket?.readyState === 1) {
          socket.send(JSON.stringify({ type: "delegation", id, cancelled }));
          if (cancelled) delegations.delete(event.delegation_item_id);
        }
        // Context also arrives for intermediate tool updates. The host owns completion.
        if (cancelled || !reportDelegation) finish(typeof id === "string" ? id : latest);
      }
      if (event?.type === "session.started") {
        if (timing && !started) timing.sessionStartedAt = now();
        started = true;
        ready();
      }
      if (!started || !connected) return;
      const speechDelta =
        snapshot.assistantPlaying === undefined &&
        assistantTurn !== undefined &&
        event?.type === "turn.delta" &&
        event.turn_id === assistantTurn &&
        typeof event.delta === "string" &&
        event.delta.trim() !== "";
      if (
        speechDelta ||
        event?.type === "output_transcript.added" ||
        event?.type === "input_transcript.added"
      ) {
        const speaking = speechDelta || event.type === "output_transcript.added";
        if (speaking && output.silent) return;
        input.level?.(snapshot.muted ? 0 : 0.65);
        if (speaking || !snapshot.muted) publish({ state: speaking ? "speaking" : "listening" });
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
    if (msg.type === "transfer_error") return publish({ error: String(msg.message) });
    if (msg.type === "error") return stop(String(msg.message));
    if (
      parseScopedThreadKey(input.threadKey) &&
      ((msg.type === "history" && msg.protocol !== 2) || (msg.type === "answer" && !companion))
    ) {
      return stop("Update T3 Code on the host to use live voice with conversation history.");
    }
    if (msg.type === "history" && Array.isArray(msg.items)) {
      companion = true;
      reportDelegation = msg.delegationReceipts === true;
      reportRequests = msg.workHistory === true;
      reportPlayback = msg.playbackReceipts === true;
      // Older hosts send no activity, which leaves the cached work in place.
      const activity = decodeVoiceActivity(msg.activity);
      if (Option.isSome(activity)) restoreActivity(input.threadKey, activity.value);
      return transcript.restore(msg.items);
    }
    if (msg.type === "delegate" && typeof msg.id === "string" && typeof msg.text === "string") {
      if (msg.kind === "request") {
        const { id, text, groupId, createdAt, afterMessageId } = msg;
        return record(
          { kind: "request", id, text },
          typeof groupId === "string" ? groupFor(groupId) : id,
          {
            ...(typeof createdAt === "string" && { createdAt }),
            ...((typeof afterMessageId === "string" || afterMessageId === null) && {
              afterMessageId,
            }),
          },
        );
      }
      const group = groupFor(msg.groupId);
      if (msg.kind === "response") record({ kind: "response", id: msg.id, text: msg.text }, group);
      if (
        msg.kind === "tool" &&
        (msg.status === "running" || msg.status === "completed" || msg.status === "failed")
      )
        record(
          {
            kind: "tool",
            id: msg.id,
            text: msg.text,
            status: msg.status,
            ...(typeof msg.detail === "string" &&
              msg.status !== "running" && { detail: msg.detail }),
          },
          group,
        );
      return;
    }
    if (
      msg.type === "callback" &&
      (msg.action === "schedule" || msg.action === "update") &&
      typeof msg.id === "string"
    )
      return input.onCallbackScheduled?.();
    if (msg.type === "investigating") {
      if (msg.active !== true) {
        // A request made during a turn can join it. The host reports no turn for that request, so
        // it ends with this one. If it gets its own turn after all, that turn reopens it below.
        const own = new Set(handoffs.values());
        const joined =
          typeof msg.groupId === "string" ? Array.from(pending).filter((id) => !own.has(id)) : [];
        return finish(groupFor(msg.groupId), joined);
      }
      if (typeof msg.groupId === "string") {
        const id = typeof msg.handoffId === "string" ? msg.handoffId : (latest ?? msg.groupId);
        handoffs.set(msg.groupId, id);
        if (handoffs.size > 200) handoffs.delete(handoffs.keys().next().value!);
        begin(id);
        const delegateActivity = snapshot.delegateActivity?.map((item) => {
          if (item.groupId !== id || !item.completedAt) return item;
          const { completedAt: _, ...open } = item;
          return open;
        });
        if (delegateActivity) {
          transcript.recordActivity(delegateActivity);
          return publish({ investigating: true, delegateActivity });
        }
      }
      return publish({ investigating: true });
    }
    if (msg.type === "answer") {
      try {
        if (timing) timing.sdpAt = now();
        await peer?.answer(msg.sdp);
      } catch {
        diagnose({ answerFailed: 1 });
        stop("Could not connect voice audio. Try again.");
      }
      return;
    }
    if (msg.type !== "tool" || typeof msg.callId !== "string" || received.has(msg.callId)) return;
    received.add(msg.callId);
    if (msg.tool === "callback_after_hangup") {
      const armed = input.onCallbackRequest?.() === true;
      socket?.send(JSON.stringify({ type: "result", callId: msg.callId, ok: armed, armed }));
      return;
    }
    if (msg.tool === "end_call") {
      // In both cases the phone should release the line without watching for a new reply.
      if (msg.transfer === true || msg.suppressReplyCallback === true)
        input.onCallbackScheduled?.();
      return stop(null, msg.callId);
    }
    let delivery: string | undefined;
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
      (msg.mode === undefined ||
        msg.mode === "auto" ||
        msg.mode === "queue" ||
        msg.mode === "steer") &&
      typeof msg.message === "string" &&
      msg.message.trim() &&
      msg.message.length <= 8000
    ) {
      try {
        if (msg.callback === true) input.onCallbackScheduled?.();
        const receipt = await input.send(msg.message, msg.messageId, msg.mode ?? "auto");
        const state = typeof receipt === "string" ? receipt : "queued";
        if (typeof receipt !== "string") queuedRunId = receipt.queuedRunId;
        delivery = state;
        ok = state !== "failed";
        text = {
          started: "The coding agent started a new turn with the message.",
          steered: "T3 steered the active coding turn with this message.",
          queued: "Queued for a later turn. The active agent has not received it yet.",
          submitted: "Submitted to T3. Delivery to the coding agent is not confirmed.",
          failed:
            "T3 could not deliver the message as requested. Check the thread. Do not retry in another mode.",
        }[state];
      } catch {
        text = "Could not confirm delivery. Check the thread before retrying.";
      }
    }
    if (!signal.aborted)
      socket?.send(
        JSON.stringify({ type: "result", callId: msg.callId, ok, text, delivery, queuedRunId }),
      );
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
      timeout = setTimeout(
        () => {
          diagnose({ connectTimeout: 1 });
          stop("Voice connection timed out.");
        },
        input.ringing ? 50_000 : 30_000,
      );
      try {
        // Callback authorization and local media setup are independent. Observe failures
        // immediately even if the user declines before the peer is created.
        if (timing) timing.setupAt = now();
        const ticket = timing
          ? input.url().then(
              (url) => ({ url, at: now() }),
              (error: unknown) => ({ error }),
            )
          : undefined;
        const connection = await input.connect(events, signal);
        if (signal.aborted) {
          connection.close();
          return;
        }
        peer = connection;
        if (timing) timing.localOfferAt = now();
        peer.prepareReadyCue?.(cue);
        peer.prepareHangUpCue?.(hangUpCue);
        peer.mute(snapshot.muted);
        const result = await ticket;
        if (result && "error" in result) throw result.error;
        if (timing && result) timing.ticketAt = result.at;
        const url = new URL(result?.url ?? (await input.url()));
        if (signal.aborted) return;
        url.searchParams.set("mode", "conversation");
        url.searchParams.set("voiceControls", "1");
        if (voiceCallbacks && input.transferFrom)
          url.searchParams.set("transferFrom", input.transferFrom);
        if (voiceCallbacks) url.searchParams.set("voiceCallbacks", "1");
        if (input.onCallbackRequest) url.searchParams.set("timedCallback", "1");
        const ref = parseScopedThreadKey(input.threadKey);
        if (ref) url.searchParams.set("threadId", ref.threadId);
        const ws = new WebSocket(url.toString());
        socket = ws;
        ws.onopen = () => {
          if (signal.aborted) {
            ws.close();
            return;
          }
          if (timing) timing.socketOpenAt = now();
          ws.send(
            JSON.stringify({
              type: "offer",
              sdp: connection.offer,
              ringing: input.ringing,
              callbackId: input.callbackContext?.id,
            }),
          );
          heartbeat = setInterval(() => {
            if (ws.readyState === 1) ws.send('{"type":"ping"}');
          }, 10000);
        };
        ws.onmessage = (e) => {
          void receive(e.data).catch(disconnect);
        };
        ws.onerror = disconnect;
        ws.onclose = ({ code }) => {
          if (code === 1013) stop("Voice is busy on this host. End another call and try again.");
          else disconnect();
        };
      } catch (e) {
        stop(e instanceof Error ? e.message : "Could not start voice.");
      }
    },
    notifyCallback({ reason, summary, id }) {
      if (!voiceCallbacks || !notified || signal.aborted || socket?.readyState !== 1) return false;
      try {
        socket.send(JSON.stringify({ type: "notify_callback", reason, summary, id }));
        return true;
      } catch {
        return false;
      }
    },
    stop() {
      if (!connected || !started) diagnose({ endedBeforeConnect: 1 });
      stop();
    },
    setMuted(muted) {
      peer?.mute(muted);
      publish({
        muted,
        mutedSpeechAt: undefined,
        state: snapshot.state === "preparing" ? "preparing" : "listening",
      });
      if (!muted) ready();
    },
    updateThread(next) {
      thread = next;
    },
  };
}
