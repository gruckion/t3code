/*
 * A Claude thread's mod panes. Desktop docks them beside the chat (c2719cf1b `mh`); a phone has
 * no room beside it, so they open as a sheet over the thread, one tab per pane.
 */
import { MOD_SURFACE_PROPS } from "@t3tools/client-runtime/state/mod-ui-tree";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { HeaderHeightContext } from "@react-navigation/elements";
import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import * as Haptics from "expo-haptics";
import { T, useGT } from "gt-react-native";
import { use, useEffect, useEffectEvent, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { NativeStackScreenOptions } from "../../native/StackHeader";
import { modUiEnvironment } from "../../state/modUi";
import { useAtomCommand } from "../../state/use-atom-command";
import { ModSurface } from "./ModSurface";
import { ModUiThreadProvider, useInstanceInvalidation, useModUiThread } from "./ModUiThread";
import { isWidgetPane } from "./useModPanesEntry";

type ModPanesTarget = {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  /** The pane to show first; the CLI's shown pane when absent. */
  readonly paneId?: string;
};

export function ModPanesSheet({ route }: StaticScreenProps<ModPanesTarget>) {
  const { environmentId, threadId } = route.params;
  return (
    <ModUiThreadProvider threadRef={scopeThreadRef(environmentId, threadId)} cwd={null}>
      <PanesBody key={route.params.paneId} initialPaneId={route.params.paneId} />
    </ModUiThreadProvider>
  );
}

function PanesBody(props: { readonly initialPaneId: string | undefined }) {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const headerHeight = use(HeaderHeightContext) ?? 0;
  const thread = useModUiThread();
  const act = useAtomCommand(modUiEnvironment.act, { reportFailure: false });
  const [chosenId, setChosenId] = useState<string | undefined>(props.initialPaneId);
  const panes = thread === null ? [] : thread.view.panes.panes;
  const shownId = thread === null ? null : thread.view.panes.shownId;
  const pane =
    panes.find((entry) => entry.id === chosenId) ??
    panes.find((entry) => entry.id === shownId) ??
    panes[0];
  const paneId = pane === undefined ? null : pane.id;
  const invalidation = useInstanceInvalidation(
    thread === null ? null : thread.view,
    paneId === null ? null : { component: "Pane", instanceId: paneId },
  );
  const [isPainted, setPainted] = useState(false);
  const [answeredPaneId, setAnsweredPaneId] = useState<string | null>(null);

  // Tell the CLI which pane is on screen and that it holds the person's attention while open.
  const tellShown = useEffectEvent((id: string | null) => {
    if (thread === null || id === null) return undefined;
    const { environmentId, threadId } = thread;
    const send = (
      action:
        | { readonly subtype: "ui_pane_show"; readonly id: string }
        | { readonly subtype: "ui_pane_focus"; readonly id: string | null },
    ) => void act({ environmentId, input: { threadId, action } });
    if (id !== shownId) send({ subtype: "ui_pane_show", id });
    send({ subtype: "ui_pane_focus", id });
    return () => send({ subtype: "ui_pane_focus", id: null });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reports the pane on screen to the CLI, and its leaving when the sheet closes.
  useEffect(() => tellShown(paneId), [paneId]);

  const closePane = (id: string) => {
    if (thread === null) return;
    void Haptics.selectionAsync();
    void act({
      environmentId: thread.environmentId,
      input: { threadId: thread.threadId, action: { subtype: "ui_close", id } },
    }).then((result) => {
      if (result._tag === "Success" && result.value.closed === true && panes.length <= 1) {
        navigation.goBack();
      }
    });
  };

  const title = pane === undefined ? gt`Panes` : pane.title === "" ? pane.id : pane.title;
  // iOS opens the sheet as tall as the pane, so a folded card is not a tall empty panel.
  const window = useWindowDimensions();
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  const fit =
    contentHeight === null
      ? null
      : Math.min(1, Math.max(0.25, (contentHeight + 12) / window.height));
  const fitDetent = fit === null ? null : Math.round(fit * 20) / 20;
  return (
    // Android's sheet header paints bg-header; the pane under it takes the same surface.
    <View
      collapsable={false}
      className={Platform.OS === "android" ? "flex-1 bg-header" : "flex-1 bg-sheet"}
    >
      <SheetHeader title={title} onClose={() => navigation.goBack()} />
      {Platform.OS === "ios" && fitDetent !== null ? (
        <NativeStackScreenOptions
          options={{
            sheetAllowedDetents: fitDetent < 1 ? [fitDetent, 1] : [1],
            sheetInitialDetentIndex: 0,
          }}
        />
      ) : null}
      {/* No ScreenContent card: a mod pane is one surface with the sheet, as on web. */}
      <ScrollView
        nestedScrollEnabled
        className="flex-1"
        // UIKit leaves this sheet's scroll view under its header, so pad by the header's height.
        contentInsetAdjustmentBehavior="never"
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={(_width, height) => setContentHeight(height)}
        contentContainerStyle={{
          paddingTop: (Platform.OS === "ios" ? headerHeight : 0) + 8,
          paddingBottom: Math.max(insets.bottom, 16) + 8,
        }}
      >
        {panes.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="gap-2 px-4 pb-3"
          >
            {panes.map((entry) => {
              const isActive = entry.id === paneId;
              return (
                <Pressable
                  key={entry.id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isActive }}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setChosenId(entry.id);
                  }}
                  hitSlop={{ top: 4, bottom: 4 }}
                  className={
                    isActive
                      ? "h-9 flex-row items-center rounded-full border border-border bg-subtle px-3.5"
                      : "h-9 flex-row items-center rounded-full border border-transparent px-3.5 active:opacity-60"
                  }
                >
                  <Text
                    numberOfLines={1}
                    className={
                      isActive
                        ? "font-t3-medium text-sm text-foreground"
                        : "text-sm text-foreground-muted"
                    }
                  >
                    {entry.title === "" ? entry.id : entry.title}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
        {thread === null || pane === undefined ? (
          <View className="items-center gap-1 px-8 py-16">
            <Text className="text-center text-sm">
              <T>No panes open</T>
            </Text>
            <Text className="text-center text-xs text-foreground-muted">
              <T>A mod opens a pane here when it has something to show.</T>
            </Text>
          </View>
        ) : (
          <View key={pane.id} className="px-4">
            <ModSurface
              environmentId={thread.environmentId}
              threadId={thread.threadId}
              component="Pane"
              instanceId={pane.id}
              propsOf={(metrics) => ({
                ...MOD_SURFACE_PROPS.Pane(metrics, {
                  title: pane.title,
                  isFocused: thread.view.panes.focusedId === pane.id,
                }),
                // A widget reads its placement as web's card gives it, so it draws the same.
                ...(isWidgetPane(pane)
                  ? { placement: "widget", anchoredEdges: ["top", "right"] }
                  : {}),
              })}
              invalidation={invalidation}
              onDrawnChange={setPainted}
              onAnswer={() => setAnsweredPaneId(pane.id)}
            />
            {isPainted ? null : answeredPaneId !== pane.id ? (
              <View className="items-center py-16">
                <ActivityIndicator />
              </View>
            ) : (
              <View accessibilityRole="text" className="items-center gap-1 py-16">
                <Text className="text-sm">
                  <T>Nothing to show yet</T>
                </Text>
                <Text className="text-xs text-foreground-muted">
                  {gt`${{ plugin: pane.plugin }} has not drawn in this pane`}
                </Text>
              </View>
            )}
            <Pressable
              accessibilityRole="button"
              onPress={() => closePane(pane.id)}
              className="mt-6 flex-row items-center justify-center gap-1.5 self-center rounded-full px-4 py-2 active:opacity-60"
            >
              <SymbolView name="xmark" size={12} tintColorClassName="accent-icon-muted" />
              <Text className="text-sm text-foreground-muted">{gt`Close pane`}</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </View>
  );
}
