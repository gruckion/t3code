import {
  subscribeVoiceMessages,
  voiceMessages,
  type LiveVoiceSnapshot,
} from "@t3tools/client-runtime/live-voice";
import { useGT } from "gt-react-native";
import { type ComponentRef, useRef, useSyncExternalStore } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";

export function VoiceCompanion({
  threadKey,
  snapshot,
}: {
  threadKey: string;
  snapshot: LiveVoiceSnapshot;
}) {
  const gt = useGT();
  const model = "Astra";
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const messages = useSyncExternalStore(subscribeVoiceMessages, () => voiceMessages(threadKey));
  return (
    <View className="mx-1 mb-2 rounded-2xl border border-border bg-background px-4 py-2">
      <View className="flex-row items-center justify-between">
        <Text className="text-xs text-foreground-muted">{gt`Live voice`}</Text>
        {snapshot.investigating && (
          <View className="flex-row items-center gap-2">
            <ActivityIndicator size="small" />
            <Text className="text-xs text-foreground-muted">
              {model} · {gt`Working…`}
            </Text>
          </View>
        )}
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
