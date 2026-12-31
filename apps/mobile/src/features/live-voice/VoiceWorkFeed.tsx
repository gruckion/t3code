import { useKeyboardScrollToEnd } from "@legendapp/list/keyboard";
import type { LegendListRef } from "@legendapp/list/react-native";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { LiveVoiceSnapshot } from "@t3tools/client-runtime/live-voice";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { useGT, useLocale, useMessages } from "gt-react-native";
import { useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { useReducedMotion, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text } from "../../components/ui/AppText";
import { ControlPill } from "../../components/ui/ControlPill";
import { ThreadFeed } from "../threads/ThreadFeed";
import { THREAD_CONTENT_READY } from "../threads/threadContentPresentation";
import { createVoiceWorkEntries } from "./voiceWorkEntries";

export function VoiceWorkFeed({
  threadKey,
  snapshot,
}: {
  threadKey: string;
  snapshot: LiveVoiceSnapshot;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const locale = useLocale();
  const { bottom } = useSafeAreaInsets();
  const listRef = useRef<LegendListRef>(null);
  const { freeze, scrollMessageToEnd } = useKeyboardScrollToEnd({ listRef });
  const inset = useSharedValue(0);
  const reduceMotion = useReducedMotion();
  const [atEnd, setAtEnd] = useState(true);
  const owner = parseScopedThreadKey(threadKey);
  const threadId = ThreadId.make(`voice-work:${threadKey}`);
  const entries = useMemo(
    () => createVoiceWorkEntries(threadId, resolve, locale),
    [threadId, resolve, locale],
  );
  const feed = useMemo(
    () => entries(snapshot.delegateActivity),
    [entries, snapshot.delegateActivity],
  );
  if (!owner || feed.length === 0) {
    return (
      <View className="flex-1 items-center justify-center">
        <Text className="text-sm text-foreground-muted">{gt`No activity yet.`}</Text>
      </View>
    );
  }
  return (
    <View className="flex-1" style={{ paddingBottom: bottom }}>
      <ThreadFeed
        environmentId={owner.environmentId}
        threadId={threadId}
        detailRef={null}
        threadTitle={gt`Work`}
        feed={feed}
        contentPresentation={THREAD_CONTENT_READY}
        queuedMessages={[]}
        dispatchingMessageId={null}
        onEditPendingMessage={null}
        latestRun={null}
        activeWorkStartedAt={null}
        runlessWorkActive={snapshot.investigating === true}
        listRef={listRef}
        freeze={freeze}
        anchorMessageId={null}
        contentInsetEndAdjustment={inset}
        keyboardOffset={0}
        onIsAtEndChange={setAtEnd}
      />
      {!atEnd && (
        <View className="absolute self-center" style={{ bottom: bottom + 12 }}>
          <ControlPill
            accessibilityLabel={gt`Scroll to end`}
            className="size-11 border border-border bg-glass-fallback shadow-md shadow-black/10"
            icon={{ ios: "chevron.down", android: "keyboard_arrow_down" }}
            onPress={() => {
              void scrollMessageToEnd({ animated: !reduceMotion, closeKeyboard: false }).catch(() =>
                freeze.set(false),
              );
            }}
          />
        </View>
      )}
    </View>
  );
}
