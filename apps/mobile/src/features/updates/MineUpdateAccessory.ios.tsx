import * as Application from "expo-application";
import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { useGT } from "gt-react-native";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, Pressable } from "react-native";
import { AppText } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { applyMineUpdate, runAppUpdateCheck } from "./app-updates";
import { nativeUpdateUrl, newerNativeRelease, requestNativeUpdate } from "./mine-updates";

const endpoint = Updates.isEnabled
  ? nativeUpdateUrl(Application.applicationId, Constants.expoConfig?.updates?.url)
  : null;

async function applyRelease(url: string, release: string | null) {
  const { liveVoiceThreadKey, hasPendingVoiceCallback } = await import("../live-voice/liveVoice");
  return applyMineUpdate(
    release ? () => requestNativeUpdate(url, release) : () => Updates.reloadAsync(),
    () =>
      liveVoiceThreadKey() === null &&
      !hasPendingVoiceCallback() &&
      AppState.currentState === "active",
  );
}

export function useMineUpdateAccessory(visible: boolean) {
  const gt = useGT();
  const { isUpdatePending } = Updates.useUpdates();
  const [release, setRelease] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const applying = useRef(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refresh the private feed while the iPhone's tab bar is visible
  useEffect(() => {
    if (!visible || !endpoint) return;
    const url = endpoint;
    let mounted = true;
    let checking = false;
    let away = AppState.currentState === "background";
    const refresh = () => {
      if (checking || away || applying.current || AppState.currentState !== "active") return;
      checking = true;
      void requestNativeUpdate(url)
        .then((offer) => {
          if (mounted) setRelease(newerNativeRelease(Application.nativeBuildVersion, offer));
        })
        .catch(() => {
          if (mounted) setRelease(null);
        })
        .finally(() => {
          checking = false;
        });
      if (!isUpdatePending) void runAppUpdateCheck();
    };
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background") away = true;
      if (state !== "active" || !away) return;
      away = false;
      refresh();
    });
    const idle = requestIdleCallback(refresh, { timeout: 2000 });
    const timer = setInterval(refresh, 120_000);
    return () => {
      mounted = false;
      cancelIdleCallback(idle);
      clearInterval(timer);
      subscription.remove();
    };
  }, [visible, isUpdatePending]);

  if (!visible || !endpoint || (!release && !isUpdatePending)) return null;
  const url = endpoint;
  const apply = () => {
    if (applying.current) return;
    applying.current = true;
    setBusy(true);
    void applyRelease(url, release)
      .then((applied) => {
        if (!applied) Alert.alert(gt`Wait for Live Voice to finish before updating.`);
        else if (release) setRelease(null);
      })
      .catch(() => {
        Alert.alert(
          release
            ? gt`Keep your iPhone unlocked and connected to your Mac, then try again.`
            : gt`Could not restart the app.`,
        );
      })
      .finally(() => {
        applying.current = false;
        setBusy(false);
      });
  };
  const title = release ? gt`App update ready` : gt`Update ready`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy }}
      disabled={busy}
      onPress={apply}
      className="flex-1 flex-row items-center gap-2.5 px-4 active:opacity-60"
    >
      {busy ? (
        <ActivityIndicator size="small" />
      ) : (
        <SymbolView name="arrow.down.circle" size={21} tintColorClassName="accent-primary" />
      )}
      <AppText numberOfLines={1} className="flex-1 text-sm font-medium text-foreground">
        {title}
      </AppText>
      <AppText className="text-sm font-semibold text-primary">
        {busy ? gt`Updating…` : gt`Update`}
      </AppText>
    </Pressable>
  );
}
