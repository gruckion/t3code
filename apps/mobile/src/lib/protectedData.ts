import { requireOptionalNativeModule } from "expo";
import { AppState, Platform } from "react-native";

const NativeControls = requireOptionalNativeModule<{
  readonly isProtectedDataAvailable?: () => Promise<boolean>;
}>("T3NativeControls");

let protectedDataAvailable: Promise<void> | undefined;
let release: (() => void) | undefined;

export function isProtectedDataAvailableSync(): boolean {
  return Platform.OS !== "ios" || AppState.currentState === "active";
}

// A locked iOS background launch cannot read startup storage. Cache readiness
// for this launch only; later device locks do not pause an initialized runtime.
export function whenProtectedDataAvailable(): Promise<void> {
  protectedDataAvailable ??= new Promise((resolve) => {
    const isAvailable = NativeControls?.isProtectedDataAvailable;
    if (isProtectedDataAvailableSync()) {
      resolve();
      return;
    }
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") done();
    });
    function done() {
      subscription.remove();
      resolve();
    }
    release = done;
    isAvailable?.().then(
      (available) => {
        if (available) done();
      },
      () => {
        // A failed check does not establish readiness; activation still can.
      },
    );
  });
  return protectedDataAvailable;
}

/**
 * Whether startup storage can load now, for work that cannot wait for an unlock. The phone may be
 * unlocked without opening the app, so a positive check also ends the wait above.
 */
export async function checkProtectedDataAvailable(): Promise<boolean> {
  if (isProtectedDataAvailableSync()) return true;
  // A missing or failed check does not say the phone is locked.
  const available = await NativeControls?.isProtectedDataAvailable?.().catch(() => undefined);
  if (available) release?.();
  return available !== false;
}
