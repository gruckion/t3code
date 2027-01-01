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
  const started = start().catch(() => {});

  return {
    id,
    /**
     * Settles when the microphone may open. CallKit must own the audio session first. Android can
     * wait on a notification prompt, so its call connects meanwhile.
     */
    ready: android ? Promise.resolve() : started,
    release() {
      if (released) return;
      released = true;
      for (const listener of listeners) listener.remove();
      stopWaiting?.();
      if (requested) void native.endLiveVoiceCall?.(id).catch(() => {});
    },
  };
}
