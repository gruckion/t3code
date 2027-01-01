import type { SiriCallModule } from "./siriCall";
import type { VoiceCallbackModule } from "./voiceCallback";

export type LiveVoiceCallModule = Pick<VoiceCallbackModule, "addListener"> & {
  // Older native builds have neither.
  startLiveVoiceCall?(id: string): Promise<void>;
  endLiveVoiceCall?(id: string): Promise<void>;
  addListener(
    event: "onLiveVoiceCallEnded",
    listener: (event: { readonly id: string }) => void,
  ): { remove(): void };
};

/**
 * Keeps the mute button of the system call equal to the app's. `mute` changes the microphone.
 * If the two disagree, the microphone stays muted.
 */
export function syncCallMute(input: {
  readonly native: Pick<VoiceCallbackModule, "setVoiceCallMuted"> | null;
  readonly id: string;
  readonly ready?: Promise<void>;
  readonly mute: (muted: boolean) => void;
}) {
  let muted = false;
  let shown = false;
  let sending = false;
  let released = false;

  async function send() {
    if (sending || !input.native?.setVoiceCallMuted) return;
    sending = true;
    try {
      await input.ready;
      while (!released && shown !== muted) {
        const next = muted;
        await input.native.setVoiceCallMuted(input.id, next);
        shown = next;
      }
    } catch {
      // The lock screen still shows a muted microphone, so do not leave it live.
      if (!released && shown && !muted) {
        muted = true;
        input.mute(true);
      }
    } finally {
      sending = false;
    }
  }

  return {
    fromApp(next: boolean) {
      if (released) return;
      muted = next;
      input.mute(next);
      void send();
    },
    fromSystem(next: boolean) {
      // An unmute that crosses an app change is older than it. A mute always applies.
      if (released || (sending && !next)) return;
      muted = next;
      if (!sending) shown = next;
      input.mute(next);
    },
    release() {
      released = true;
    },
  };
}

/**
 * Shows a call the user started in the system call UI. A failed start leaves the voice call
 * running without it. Returns undefined on native builds that do not support it.
 */
export function showLiveVoiceCall(input: {
  readonly native: LiveVoiceCallModule | null;
  readonly uuid: () => string;
  readonly stop: () => void;
  readonly mute: (muted: boolean) => void;
  /** Set on Android only. */
  readonly android?: {
    readonly askForNotifications: () => Promise<unknown>;
    readonly isVisible: () => boolean;
    readonly onVisible: (listener: () => void) => { remove(): void };
  };
}) {
  const { native, android } = input;
  if (!native?.startLiveVoiceCall || !native.endLiveVoiceCall) return;
  const id = input.uuid();
  let released = false;
  let requested = false;
  let stopWaiting: (() => void) | undefined;
  const isThisCall = (event: { readonly id: string }) =>
    !released && event.id.toLowerCase() === id.toLowerCase();
  const listeners = [
    native.addListener("onLiveVoiceCallEnded", (event) => {
      if (isThisCall(event)) input.stop();
    }),
  ];
  if (!android) {
    listeners.push(
      native.addListener("onVoiceCallback", (event) => {
        if (isThisCall(event) && (event.action === "mute" || event.action === "unmute"))
          input.mute(event.action === "mute");
      }),
    );
  }

  async function start() {
    if (android) {
      // The call works without the notification, so a refusal changes nothing else.
      await android.askForNotifications().catch(() => {});
      // Android refuses a microphone service from the background, and its prompt backgrounds the app.
      if (!released && !android.isVisible()) {
        await new Promise<void>((resolve) => {
          const subscription = android.onVisible(() => stopWaiting?.());
          stopWaiting = () => {
            subscription.remove();
            resolve();
          };
        });
      }
    }
    if (released) return;
    requested = true;
    await native?.startLiveVoiceCall?.(id);
  }
  const started = start();
  const settled = started.catch(() => {});

  return {
    id,
    /** Rejects with the native error when the system refuses the call. */
    started,
    /**
     * Settles when the microphone may open. CallKit must own the audio session first. Android can
     * wait on a notification prompt, so its call connects meanwhile.
     */
    ready: android ? Promise.resolve() : settled,
    release() {
      if (released) return;
      released = true;
      for (const listener of listeners) listener.remove();
      stopWaiting?.();
      if (requested) void native.endLiveVoiceCall?.(id).catch(() => {});
    },
  };
}

export type LiveVoiceSystemCall = NonNullable<ReturnType<typeof showLiveVoiceCall>>;

function callDenied(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ERR_CALL_DENIED"
  );
}

/**
 * Starts the call of a Siri request, then hands it to Live voice. Native code answers Siri when
 * iOS accepts the call. Returns whether the request led to a call.
 */
export async function placeSiriCall<Host>(input: {
  readonly native: (LiveVoiceCallModule & Pick<SiriCallModule, "getPendingSiriCall">) | null;
  readonly id: string;
  readonly busy: () => boolean;
  /** Receives the cancel function while the call starts, and undefined after that. */
  readonly onOpening: (cancel: (() => void) | undefined) => void;
  readonly resume: () => Promise<Host>;
  readonly adopt: (host: Host, call: LiveVoiceSystemCall) => void;
  readonly ringBack: (host: Host) => Promise<boolean>;
  readonly stop: () => void;
  readonly mute: (muted: boolean) => void;
}) {
  const { native, id } = input;
  const isPending = async () => (await native?.getPendingSiriCall?.())?.id === id;
  if (!(await isPending()) || input.busy()) return false;

  let adopted = false;
  let cancelled = false;
  let muted = false;
  const call = showLiveVoiceCall({
    native,
    uuid: () => id,
    stop: () => (adopted ? input.stop() : cancel()),
    mute(next) {
      muted = next;
      if (adopted) input.mute(next);
    },
  });
  if (!call) return false;
  function cancel() {
    if (cancelled || adopted) return;
    cancelled = true;
    call?.release();
    input.onOpening(undefined);
  }
  input.onOpening(cancel);

  // Siri waits for the system call only, so the connection resumes beside it.
  const resuming = input.resume();
  resuming.catch(() => {});
  try {
    await call.started;
  } catch (error) {
    if (cancelled) return false;
    cancel();
    if (!callDenied(error)) return false;
    const host = await resuming;
    // Siri can time out, or the user can start another call, while the connection resumes.
    if (!(await isPending()) || input.busy()) return false;
    return input.ringBack(host);
  }
  try {
    const host = await resuming;
    if (cancelled) return false;
    adopted = true;
    input.onOpening(undefined);
    input.adopt(host, call);
    if (muted) input.mute(true);
    return true;
  } catch (error) {
    cancel();
    throw error;
  }
}
