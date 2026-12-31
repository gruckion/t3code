import type { EnvironmentThread } from "@t3tools/client-runtime/state/shell";

type Projection = EnvironmentThread["projection"];

export type CallbackEvent = {
  readonly id: string;
  readonly action: "answer" | "end" | "mute" | "unmute";
};

export type VoiceCallbackModule = {
  showVoiceCallback(id: string): Promise<void>;
  endVoiceCallback(id: string): void | Promise<void>;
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
  if (run.status === "failed") return { key: run.id, content: "", ordinal: run.ordinal };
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
    const update = { key: item.id, ordinal: run.ordinal, content: String(item.updatedAt) };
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
          return { ...update, content: item.markdown };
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
          return { ...update, content: item.text };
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

  function stopWatching() {
    watching = false;
    clearTimeout(timer);
    unsubscribe?.();
    unsubscribe = undefined;
  }

  function clear() {
    stopWatching();
    listener?.remove();
    listener = undefined;
    const id = incoming;
    incoming = undefined;
    if (id) void Promise.resolve(input.native.endVoiceCallback(id)).catch(() => {});
  }

  function ring() {
    if (!watching) return;
    stopWatching();
    const id = input.uuid();
    incoming = id;
    listener = input.native.addListener("onVoiceCallback", (event) => {
      if (event.id.toLowerCase() !== incoming?.toLowerCase()) return;
      if (event.action === "end") {
        incoming = undefined;
        clear();
        if (answered) input.stop();
      } else if (event.action === "answer" && !answered) {
        answered = true;
        if (!input.answer()) clear();
      } else if (answered && (event.action === "mute" || event.action === "unmute")) {
        input.mute(event.action === "mute");
      }
    });
    void input.native.showVoiceCallback(id).catch(() => {
      if (!answered) clear();
    });
  }

  if (input.restart) {
    const cancel = input.restart(ring);
    // The Mac may already be ready when the subscription starts.
    if (watching) unsubscribe = cancel;
    else cancel();
    return clear;
  }

  if (input.requested) {
    timer = setTimeout(ring, 5000);
    return clear;
  }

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
    if (candidate?.key === next?.key && candidate?.content === next?.content) return;
    clearTimeout(timer);
    candidate = next;
    if (candidate) timer = setTimeout(ring, 5000);
  });
  return clear;
}
