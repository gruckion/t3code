import { useNavigation } from "@react-navigation/native";
import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import { Pressable, ScrollView, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { isWidgetPane } from "./useModPanesEntry";
import { useModUiThread } from "./ModUiThread";

/**
 * The panes mods open `placement: "widget"`. Web seats them in the thread details card; a phone
 * has no card beside the chat, so each is a pill above the composer that opens it in the sheet.
 */
export function ModWidgetRow() {
  const gt = useGT();
  const navigation = useNavigation();
  const thread = useModUiThread();
  if (thread === null) return null;
  const widgets = thread.view.panes.panes.filter(isWidgetPane);
  if (widgets.length === 0) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      className="shrink-0 grow-0"
      contentContainerClassName="gap-2 px-3 pb-2"
    >
      {widgets.map((pane) => {
        const title = pane.title === "" ? pane.id : pane.title;
        return (
          <Pressable
            key={pane.id}
            accessibilityRole="button"
            accessibilityLabel={gt`Open ${{ title }} from ${{ plugin: pane.plugin }}`}
            hitSlop={{ top: 4, bottom: 4 }}
            onPress={() => {
              void Haptics.selectionAsync();
              navigation.navigate("ThreadModPanes", {
                environmentId: thread.environmentId,
                threadId: thread.threadId,
                paneId: pane.id,
              });
            }}
            className="h-9 max-w-72 flex-row items-center gap-2 rounded-full border border-border bg-adaptive-black-a2p5-white-a2p5 pl-3 pr-2.5 active:opacity-70"
          >
            <SymbolView name="sidebar.right" size={13} tintColorClassName="accent-icon-muted" />
            <Text numberOfLines={1} className="shrink font-t3-medium text-sm text-foreground">
              {title}
            </Text>
            <Text numberOfLines={1} className="shrink text-xs text-foreground-muted">
              {pane.plugin}
            </Text>
            <View className="-ml-0.5">
              <SymbolView name="chevron.right" size={11} tintColorClassName="accent-icon-muted" />
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
