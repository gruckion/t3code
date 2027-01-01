import { requireOptionalNativeModule } from "expo";
import type { LiveVoiceCallModule } from "./liveVoiceCall";
import type { CallbackNative } from "./serverCallback";
import type { SiriCallModule } from "./siriCall";

export const callAudio = requireOptionalNativeModule<
  CallbackNative &
    LiveVoiceCallModule &
    SiriCallModule & {
      setLiveVoiceAudio?: (enabled: boolean) => Promise<void>;
    }
>("T3VoiceTranscription");

// Read Aloud can outlive a call or pause while the assistant speaks. The last user
// releases the native observer, which only redirects the built-in phone receiver.
const holders = new Set<symbol>();
let ready = Promise.resolve();

export function holdVoiceAudioRoute() {
  const holder = Symbol();
  if (!holders.size) {
    ready = Promise.resolve(callAudio?.setLiveVoiceAudio?.(true)).catch(() => {});
  }
  holders.add(holder);
  return {
    ready,
    release() {
      if (holders.delete(holder) && !holders.size)
        void callAudio?.setLiveVoiceAudio?.(false).catch(() => {});
    },
  };
}
