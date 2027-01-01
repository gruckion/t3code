import type { EnvironmentThread } from "@t3tools/client-runtime/state/shell";

type Projection = EnvironmentThread["projection"];

export type CallbackEvent = {
  readonly id: string;
  readonly incomingAt?: string;
  readonly ringingAt?: string;
  readonly answerAt?: string;
  readonly action: "answer" | "end" | "mute" | "unmute";
  readonly status?: "blocked" | "missed" | "failed" | "declined";
};

// The Expo bridge on build 7 passes CallKit's NSError as a localized description.
export function blockedByFocus(message: string) {
  return /com\.apple\.CallKit\.error\.incomingcall\b[^0-9]*3\b/i.test(message);
}

export type CallbackStatus =
  | "manual-connected"
  | "callback-connected"
  | "request-refused"
  | "armed"
  | "unavailable"
  | "waiting-for-reply"
  | "waiting-for-restart"
  | "scheduled"
  | "presenting"
  | "accepted"
  | "filtered-by-focus"
  | "failed"
  | "answered"
  | "answer-unavailable"
  | "ended"
  | "cancelled"
  | "end-failed";

export type VoiceCallbackModule = {
  scheduleVoiceCallback?(id: string): Promise<void>;
  showVoiceCallback(id: string): Promise<void>;
  endVoiceCallback(id: string): void | Promise<void>;
  /** iOS only. Older native builds do not have it. */
  setVoiceCallMuted?(id: string, muted: boolean): Promise<void>;
  addListener(
    event: "onVoiceCallback",
    listener: (event: CallbackEvent) => void,
  ): { remove(): void };
};

export type VoiceCallbackWatch = {
  readonly subscribeThread: (update: (thread: EnvironmentThread | null) => void) => () => void;
  readonly answer: () => boolean;
};

function latestRun(projection: Projection) {
  let latest: Projection["runs"][number] | undefined;
  for (const run of projection.runs) {
    if (run.status === "queued" && run.queueHeld) continue;
    if (!latest || run.ordinal > latest.ordinal) latest = run;
  }
  return latest;
}

function callbackUpdate(projection: Projection) {
  const { runs, thread, visibleTurnItems, runtimeRequests, plans } = projection;
  const run = latestRun(projection);
  if (!run) return null;
  if (
    runs.some(
      (other) =>
        (other !== run && other.status === "running") ||
        other.status === "starting" ||
        other.status === "preparing" ||
        (other.status === "queued" && !other.queueHeld),
    )
  )
    return null;
  if (run.status === "failed")
    return {
      key: run.id,
      summary: "",
      updatedAt: null,
      ordinal: run.ordinal,
      reason: "The task failed.",
    };
  if (run.status !== "completed" && run.status !== "waiting" && run.status !== "running")
    return null;

  for (let i = visibleTurnItems.length - 1; i >= 0; i--) {
    const { item, sourceThreadId, visibility } = visibleTurnItems[i]!;
    if (
      visibility !== "local" ||
      sourceThreadId !== thread.id ||
      item.threadId !== thread.id ||
      item.parentItemId ||
      item.runId !== run.id
    )
      continue;
    // Live approvals and questions pause the provider while its run still says running.
    if (run.status === "running" && item.status !== "waiting") return null;
    const update = {
      key: item.id,
      ordinal: run.ordinal,
      updatedAt: item.updatedAt,
      summary: "",
      reason: "This thread needs your review.",
    };
    switch (item.type) {
      case "approval_request":
      case "user_input_request":
        if (
          runtimeRequests.some(
            (request) =>
              request.id === item.requestId &&
              request.status === "pending" &&
              request.responseCapability.type !== "message",
          )
        )
          return update;
        break;
      case "secret_request":
        if (item.secretStatus === "pending") return update;
        break;
      case "link_request":
        if (item.linkStatus === "pending") return update;
        break;
      case "proposed_plan":
        if (item.streaming || run.status === "running") return null;
        if (
          item.status === "completed" &&
          item.markdown.trim() &&
          plans.some((plan) => plan.id === item.planId && plan.status === "active")
        )
          return { ...update, summary: item.markdown };
        break;
      case "assistant_message":
        if (item.streaming) return null;
        if (
          run.status === "completed" &&
          item.status === "completed" &&
          !item.commandRun &&
          !item.delivery &&
          (!item.phase || item.phase === "final_answer") &&
          item.text.trim()
        )
          return { ...update, summary: item.text, reason: "New reply" };
        break;
    }
  }
  return null;
}

/** Consume the watch before presenting CallKit so a decline or presentation failure never retries. */
export function watchVoiceCallback(
  input: VoiceCallbackWatch & {
    readonly native: VoiceCallbackModule;
    readonly requested?: boolean;
    readonly restart?: (ready: () => void) => () => void;
    readonly focusMessage: string;
    readonly onError: (message: string) => void;
    readonly report: (status: CallbackStatus) => void;
    readonly onFinish?: () => void;
    readonly uuid: () => string;
    readonly stop: () => void;
    readonly mute: (muted: boolean) => void;
  },
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let candidate: ReturnType<typeof callbackUpdate> = null;
  let baseline: { ordinal: number; seen: Set<string> } | undefined;
  let incoming: string | undefined;
  let answered = false;
  let listener: { remove(): void } | undefined;
  let unsubscribe: (() => void) | undefined;
  let watching = true;
  let finished = false;
  const timed = Boolean(input.requested && !input.restart);
  const watch = {
    clear,
    get pending() {
      return (watching && timed) || (incoming !== undefined && !answered);
    },
    get answeredContext() {
      if (!answered || !candidate) return;
      return {
        reason: candidate.reason,
        summary: candidate.summary,
      };
    },
    get answeredId() {
      return answered ? incoming : undefined;
    },
  };

  function stopWatching() {
    watching = false;
    clearTimeout(timer);
    unsubscribe?.();
    unsubscribe = undefined;
  }

  async function dismiss(id: string) {
    try {
      await input.native.endVoiceCallback(id);
    } catch (error) {
      input.report("end-failed");
      input.onError(error instanceof Error ? error.message : String(error));
    }
  }

  function clear(reason?: "disconnect" | "leave") {
    // A requested phone call belongs to the session, even if the composer unmounts.
    if (finished || (reason && timed) || (reason === "disconnect" && input.restart)) return;
    if (watch.pending) input.report("cancelled");
    finished = true;
    stopWatching();
    listener?.remove();
    listener = undefined;
    const id = incoming;
    incoming = undefined;
    if (id) void dismiss(id);
    input.onFinish?.();
  }

  async function ring() {
    if (!watching) return;
    stopWatching();
    if (!timed || !input.native.scheduleVoiceCallback) input.report("presenting");
    try {
      const id = input.uuid();
      incoming = id;
      listener = input.native.addListener("onVoiceCallback", (event) => {
        if (event.id.toLowerCase() !== incoming?.toLowerCase()) return;
        if (event.action === "end") {
          input.report("ended");
          incoming = undefined;
          clear();
          if (answered) input.stop();
        } else if (event.action === "answer" && !answered) {
          answered = true;
          input.report("answered");
          if (!input.answer()) {
            input.report("answer-unavailable");
            clear();
          }
        } else if (answered && (event.action === "mute" || event.action === "unmute")) {
          input.mute(event.action === "mute");
        }
      });
      if (timed && input.native.scheduleVoiceCallback) await input.native.scheduleVoiceCallback(id);
      else await input.native.showVoiceCallback(id);
      // CallKit accepted the report. Only a native action can confirm an answer.
      if (!finished && !answered) input.report("accepted");
    } catch (error) {
      if (finished || answered) return;
      const message = error instanceof Error ? error.message : String(error);
      const filtered = blockedByFocus(message);
      input.report(filtered ? "filtered-by-focus" : "failed");
      incoming = undefined;
      clear();
      input.onError(filtered ? input.focusMessage : message);
    }
  }

  if (input.restart) {
    input.report("waiting-for-restart");
    const cancel = input.restart(() => void ring());
    // The Mac may already be ready when the subscription starts.
    if (watching) unsubscribe = cancel;
    else cancel();
    return watch;
  }

  if (input.requested) {
    input.report("scheduled");
    if (input.native.scheduleVoiceCallback) void ring();
    else timer = setTimeout(() => void ring(), 5000);
    return watch;
  }

  input.report("waiting-for-reply");
  unsubscribe = input.subscribeThread((thread) => {
    if (!baseline && thread) {
      const run = latestRun(thread.projection);
      const seen = new Set<string>();
      if (run?.status === "failed") seen.add(run.id);
      for (const { item } of thread.projection.visibleTurnItems) {
        if (item.runId !== run?.id || ("streaming" in item && item.streaming)) continue;
        if (item.status === "completed" || item.status === "waiting") seen.add(item.id);
      }
      baseline = { ordinal: run?.ordinal ?? 0, seen };
      return;
    }
    const update = thread && callbackUpdate(thread.projection);
    const next =
      update && baseline && update.ordinal >= baseline.ordinal && !baseline.seen.has(update.key)
        ? update
        : null;
    if (
      candidate?.key === next?.key &&
      candidate?.updatedAt === next?.updatedAt &&
      candidate?.summary === next?.summary
    )
      return;
    clearTimeout(timer);
    candidate = next;
    if (candidate) timer = setTimeout(() => void ring(), 5000);
  });
  return watch;
}
