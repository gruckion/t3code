import { blockedByFocus, type CallbackEvent, type VoiceCallbackModule } from "./voiceCallback";

type Callback = { id: string; threadId: string; reason: string; summary: string };
type Status =
  | NonNullable<CallbackEvent["status"]>
  | "ringing"
  | "answered"
  | "connected"
  | "spoken";
export type CallbackRequest =
  | { action: "due" }
  | { action: "claim"; id: string; push?: true }
  | { action: "register"; token: string }
  | { action: "report"; id: string; status: Status };

type Response = {
  readonly ok: boolean;
  readonly callbacks?: readonly Callback[];
  readonly claimed?: boolean;
  readonly callback?: Callback;
};
type Push = Omit<CallbackEvent, "action"> & { action: "ringing" | "answer" | "end" };
export type CallbackNative = VoiceCallbackModule & {
  prepareVoiceCallback?(id: string): Promise<boolean>;
  voiceCallbackMediaConnected?(id: string): Promise<void>;
  getVoicePushToken?(): Promise<string | null>;
  getPendingVoicePush?(): Promise<Push | null>;
  addListener(event: "voiceCallbackPush", listener: (event: Push) => void): { remove(): void };
};
export type CallbackAnswer = {
  timing?: Record<string, number>;
  context: Callback;
  accepted?: Promise<boolean>;
  connected(): void;
  ended(): void;
};
type Call = {
  timing: Record<string, number>;
  context: Callback;
  pushed: boolean;
  since: number;
  answered: boolean;
  started: boolean;
  accept?: (accepted: boolean) => void;
  reveal: boolean;
  connected: boolean;
  muted: boolean;
};

export function receiveServerCallbacks(input: {
  native: CallbackNative;
  post: (request: CallbackRequest) => Promise<Response>;
  ready: () => boolean;
  restorePush?: () => Promise<void>;
  foreground: () => boolean;
  activeThread: () => string | null;
  busy: () => boolean;
  speak: (context: Callback) => boolean;
  clearPassiveWatch: () => void;
  answer: (answer: CallbackAnswer) => boolean;
  navigate: (threadId: string) => void;
  focusBlocked: (threadId: string) => void;
  stop: () => void;
  mute: (muted: boolean) => void;
}) {
  let disposed = false;
  let polling = false;
  let refresh = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let call: Call | undefined;
  let pushed: Push | undefined;
  let restoreAttempts = 0;
  let lastPush: string | undefined;
  let token: string | undefined;
  let screen: { threadId: string; answer: (answer: CallbackAnswer) => boolean } | undefined;

  // Keep status reports in order even when the phone is answered before the first POST returns.
  let queue = Promise.resolve();
  function post(request: CallbackRequest) {
    const next = queue.then(() => {
      if (disposed || !input.ready()) throw new Error("Disconnected");
      return input.post(request);
    });
    queue = next.then(
      () => {},
      () => {},
    );
    return next;
  }
  function report(context: Callback, status: Status) {
    if (status === "blocked") input.focusBlocked(context.threadId);
    void post({ action: "report", id: context.id, status }).catch(() => {});
  }
  function dismiss(id: string) {
    void Promise.resolve(input.native.endVoiceCallback(id)).catch(() => {});
  }
  function finish(current: Call, event?: CallbackEvent | Push) {
    if (call !== current) return;
    call = undefined;
    current.accept?.(false);
    if (!current.connected) {
      const status = current.answered
        ? "failed"
        : (event?.status ?? (Date.now() - current.since >= 29_000 ? "missed" : "declined"));
      report(current.context, status);
    }
    if (!event) dismiss(current.context.id);
    if ((event || disposed) && current.started) input.stop();
  }
  function reveal(current: Call) {
    if (!current.reveal || !input.foreground()) return;
    current.reveal = false;
    if (screen?.threadId !== current.context.threadId) input.navigate(current.context.threadId);
  }
  function ringing(current: Call) {
    const id = current.context.id;
    report(current.context, "ringing");
    // Only a native build that can silence WebRTC before CallKit activation may warm the peer.
    void input.native
      .prepareVoiceCallback?.(id)
      .then((ready) => {
        if (
          !ready ||
          current !== call ||
          current.answered ||
          current.started ||
          input.activeThread() !== null ||
          !input.ready()
        )
          return;
        const accepted = new Promise<boolean>((resolve) => {
          current.accept = resolve;
        });
        connect(current, accepted);
      })
      .catch(() => {});
  }
  function connect(current: Call, accepted?: Promise<boolean>) {
    if (input.activeThread() !== null || !input.ready()) return finish(current);
    current.started = true;
    // CallKit can answer with React Navigation suspended or before the composer exists.
    const answer = screen?.threadId === current.context.threadId ? screen.answer : input.answer;
    const started = answer({
      context: current.context,
      timing: current.timing,
      ...(accepted && { accepted }),
      connected: () => {
        if (current === call && current.answered && !current.connected) {
          current.connected = true;
          report(current.context, "connected");
        }
      },
      ended: () => finish(current),
    });
    if (!started) return finish(current);
    if (current.muted) input.mute(true);
  }
  function action(event: CallbackEvent | Push) {
    const current = call;
    if (!current || current.context.id.toLowerCase() !== event.id.toLowerCase()) return;
    if (event.action === "end") return finish(current, event);
    if (event.action === "answer" && !current.answered) {
      current.answered = true;
      for (const stage of ["incomingAt", "ringingAt", "answerAt"] as const) {
        const at = Number(event[stage]);
        if (Number.isSafeInteger(at) && at > 0) current.timing[stage] = at;
      }
      current.timing.answerHandledAt = Date.now();
      report(current.context, "answered");
      if (current.accept) current.accept(true);
      else connect(current);
      if (current === call) reveal(current);
    } else if (event.action === "mute" || event.action === "unmute") {
      current.muted = event.action === "mute";
      if (current.started) input.mute(current.muted);
    }
  }
  function present(context: Callback, push?: Push) {
    const active = input.activeThread();
    if (active !== null || input.busy() || call || !input.ready()) {
      if (push) dismiss(context.id);
      report(context, active === context.threadId && input.speak(context) ? "spoken" : "missed");
      return;
    }
    input.clearPassiveWatch();
    const current: Call = {
      context,
      pushed: !!push,
      timing: { claimedAt: Date.now() },
      since: Date.now(),
      answered: false,
      started: false,
      reveal: true,
      connected: false,
      muted: false,
    };
    call = current;
    if (push) {
      if (push.action === "ringing") ringing(current);
      else if (push.action === "answer") report(context, "ringing");
      action(push);
      return;
    }
    void input.native
      .showVoiceCallback(context.id)
      .then(() => {
        if (call === current && !current.answered) ringing(current);
      })
      .catch((error: unknown) => {
        if (call !== current || current.answered) return;
        call = undefined;
        report(context, blockedByFocus(String(error)) ? "blocked" : "failed");
      });
  }
  async function poll() {
    if (disposed) return;
    if (call?.answered) reveal(call);
    clearTimeout(timer);
    if (polling) {
      refresh = true;
      return;
    }
    polling = true;
    let delay = 5000;
    try {
      // A locked launch does not mount the normal connection until the phone is unlocked.
      if (pushed && pushed.action !== "end" && !input.foreground()) {
        restoreAttempts++;
        await input.restorePush?.();
        if (!input.ready()) delay = 1000;
      }
      if (disposed || !input.ready()) return;
      if (pushed) {
        const id = pushed.id;
        const result = await post({ action: "claim", id, push: true });
        if (disposed || pushed?.id !== id) return;
        const push = pushed;
        pushed = undefined;
        lastPush = id;
        if (result.claimed && result.callback?.id === id) present(result.callback, push);
        else dismiss(id);
        return;
      }
      if (token) {
        await post({ action: "register", token });
        token = undefined;
      }
      const active = input.activeThread();
      if ((!input.foreground() && active === null) || (call && !call.connected) || input.busy())
        return;
      const due = await post({ action: "due" });
      if (disposed || pushed) return;
      const next = due.callbacks?.find((item) => active === null || active === item.threadId);
      if (!next) return;
      const result = await post({ action: "claim", id: next.id });
      if (disposed || !result.claimed) return;
      present(result.callback ?? next);
    } catch {
      delay = pushed ? 1000 : 15_000;
    } finally {
      polling = false;
      if (
        !disposed &&
        ((pushed &&
          pushed.action !== "end" &&
          !input.foreground() &&
          input.restorePush &&
          restoreAttempts < 3) ||
          (input.ready() &&
            (refresh || pushed || input.foreground() || input.activeThread() !== null)))
      ) {
        timer = setTimeout(() => void poll(), refresh ? 0 : delay);
      }
      refresh = false;
    }
  }
  function onPush(event: Push) {
    if (disposed) return;
    if (event.id.toLowerCase() === call?.context.id.toLowerCase()) return action(event);
    if (event.id === lastPush) return;
    if (pushed?.id === event.id && (pushed.action === "end" || event.action === "ringing")) return;
    if (event.id !== pushed?.id || event.action === "answer") restoreAttempts = 0;
    pushed = event;
    void poll();
  }
  const listener = input.native.addListener("onVoiceCallback", (event) => {
    if (!call?.pushed || event.action === "mute" || event.action === "unmute") action(event);
  });
  const native = input.native;
  const pushListener =
    native.getPendingVoicePush && native.addListener("voiceCallbackPush", onPush);
  void native
    .getPendingVoicePush?.()
    .then((event) => {
      if (event) onPush(event);
    })
    .catch(() => {});
  void native
    .getVoicePushToken?.()
    .then((value) => {
      if (value) {
        token = value;
        void poll();
      }
    })
    .catch(() => {});
  return {
    poll,
    get pending() {
      return !!call || !!pushed;
    },
    bind(threadId: string, answer: (answer: CallbackAnswer) => boolean) {
      const next = { threadId, answer };
      screen = next;
      return () => {
        if (screen === next) screen = undefined;
      };
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      listener.remove();
      pushListener?.remove();
      if (call) finish(call);
    },
  };
}
