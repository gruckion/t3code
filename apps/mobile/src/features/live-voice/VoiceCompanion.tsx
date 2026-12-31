import {
  subscribeVoiceMessages,
  voiceMessages,
  type LiveVoiceSnapshot,
} from "@t3tools/client-runtime/live-voice";
import { useGT } from "gt-react-native";
import { type ComponentRef, useRef, useState, useSyncExternalStore } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SymbolView } from "../../components/ui/AppSymbol";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { WorkspaceInspectorSheet } from "../layout/workspace-inspector-sheet";
import { AppText as Text } from "../../components/ui/AppText";

const ASTRA = "Astra";

export function VoiceCompanion({
  threadKey,
  snapshot,
}: {
  threadKey: string;
  snapshot: LiveVoiceSnapshot;
}) {
  const gt = useGT();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const messages = useSyncExternalStore(subscribeVoiceMessages, () => voiceMessages(threadKey));
  return (
    <View className="mx-1 mb-2 rounded-2xl border border-border bg-background px-4 py-2">
      <View className="flex-row items-center justify-between">
        <Text className="text-xs text-foreground-muted">{gt`Live voice`}</Text>
        <AstraChat key={threadKey} snapshot={snapshot} />
      </View>
      {messages.length > 0 && (
        <ScrollView
          ref={scroll}
          style={{ maxHeight: 132 }}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
        >
          {messages.map((message) => (
            <Text
              key={message.id}
              className={
                message.role === "user"
                  ? "mt-2 max-w-[90%] self-end rounded-xl bg-muted px-3 py-1.5 text-sm text-foreground"
                  : "mt-2 max-w-[95%] self-start text-sm text-foreground"
              }
            >
              {message.text}
            </Text>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function AstraChat({ snapshot }: { snapshot: LiveVoiceSnapshot }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLiveRegion="polite"
        hitSlop={10}
        onPress={() => setOpen(true)}
        className="flex-row items-center gap-1.5 active:opacity-70"
      >
        {snapshot.investigating && (
          <SymbolView
            name="brain"
            size={14}
            weight="medium"
            tintColorClassName="accent-foreground-muted"
            type="monochrome"
          />
        )}
        <Text className="text-xs text-foreground-muted">
          {ASTRA}
          {snapshot.investigating && <> · {gt`thinking…`}</>}
        </Text>
      </Pressable>
      <WorkspaceInspectorSheet
        open={open}
        onClose={close}
        content={{
          active: "astra",
          panes: [
            {
              key: "astra",
              render: () => (
                <View className="flex-1 bg-background">
                  <SheetHeader title={ASTRA} presentation="inline" onClose={close} />
                  <AstraActivity items={snapshot.delegateActivity} />
                </View>
              ),
            },
          ],
        }}
      />
    </>
  );
}

function AstraActivity({ items = [] }: { items: LiveVoiceSnapshot["delegateActivity"] }) {
  const gt = useGT();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const follow = useRef(true);
  return (
    <ScrollView
      ref={scroll}
      className="flex-1"
      contentContainerStyle={{ padding: 16, paddingBottom: 44, gap: 14 }}
      onScroll={({ nativeEvent: e }) => {
        follow.current = e.contentSize.height - e.layoutMeasurement.height - e.contentOffset.y < 40;
      }}
      onContentSizeChange={() => {
        if (follow.current) scroll.current?.scrollToEnd({ animated: false });
      }}
    >
      {items.length === 0 && (
        <Text className="text-sm text-foreground-muted">{gt`No activity yet.`}</Text>
      )}
      {items.map((item) => {
        if (item.kind === "tool") {
          const status =
            item.status === "running"
              ? gt`Running`
              : item.status === "completed"
                ? gt`Completed`
                : item.status === "failed"
                  ? gt`Failed`
                  : undefined;
          return (
            <Text key={item.id} selectable className="text-xs text-foreground-muted">
              {gt`Tool`} · {item.text}
              {status && <> · {status}</>}
            </Text>
          );
        }
        const request = item.kind === "request";
        return (
          <View
            key={item.id}
            className={
              request ? "max-w-[90%] self-end rounded-xl bg-muted px-3 py-2" : "self-start"
            }
          >
            <Text className="text-xs text-foreground-muted">
              {request ? gt`Live voice` : ASTRA}
            </Text>
            <Text selectable className="text-sm text-foreground">
              {item.text}
            </Text>
          </View>
        );
      })}
    </ScrollView>
  );
}
