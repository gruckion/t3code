import {
  subscribeVoiceMessages,
  voiceMessages,
  type LiveVoiceSnapshot,
} from "@t3tools/client-runtime/live-voice";
import { useGT } from "gt-react-native";
import { type ComponentRef, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { runOnJS } from "react-native-reanimated";
import {
  COMPOSER_BOTTOM_GUTTER,
  useComposerBottomInset,
  useComposerChrome,
} from "../../components/ComposerSurface";
import { SymbolView } from "../../components/ui/AppSymbol";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { useBarInset } from "../../components/ui/useBarInset";
import { usePageKeyboardHeight } from "../keyboard/usePageKeyboardHeight";
import { WorkspaceInspectorSheet } from "../layout/workspace-inspector-sheet";
import { AppText as Text } from "../../components/ui/AppText";

const ASTRA = "Astra";
/** Releasing the handle below this height collapses the transcript. */
const MIN_TRANSCRIPT_HEIGHT = 56;
const ACCESSIBILITY_RESIZE_STEP = 80;
/** The card without its transcript: grip 16, header row 44, padding 8, borders 2. */
const CARD_CHROME = 70;
/** The live voice bar 44, the composer's top padding 6, this card's bottom margin 8, a gap 8. */
const COMPOSER_CHROME = 66;

export function VoiceCompanion({
  threadKey,
  snapshot,
}: {
  threadKey: string;
  snapshot: LiveVoiceSnapshot;
}) {
  const gt = useGT();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [size, setSize] = useState<"small" | "normal" | "large" | number>("normal");
  const { height } = useWindowDimensions();
  const messages = useSyncExternalStore(subscribeVoiceMessages, () => voiceMessages(threadKey));

  // The keyboard covers the bottom inset, so only the taller of the two takes room.
  const covered = Math.max(usePageKeyboardHeight(), useComposerBottomInset());
  const composerHeight =
    COMPOSER_CHROME + COMPOSER_BOTTOM_GUTTER + useComposerChrome().paddingVertical * 2;
  const available = Math.max(
    0,
    Math.floor(height - useBarInset() - covered - composerHeight - CARD_CHROME),
  );
  const normalHeight = Math.min(132, height * 0.28, available);
  const dragged = typeof size === "number";
  // A dragged height is kept as chosen and only limited here, so it returns after a rotation.
  const transcriptHeight = dragged
    ? Math.min(size, available)
    : size === "large"
      ? Math.min(height * 0.45, available)
      : normalHeight;
  const expanded = size === "large" || (dragged && transcriptHeight > normalHeight);
  const showsTranscript = size !== "small" && (dragged || messages.length > 0);

  const shownHeight = useRef(0);
  const atEnd = useRef(true);
  const dragStart = useRef({ y: 0, height: 0 });
  const currentHeight = () => (showsTranscript ? shownHeight.current : 0);
  const resizeTo = (next: number) => setSize(Math.min(Math.max(next, 0), available));
  const settle = () =>
    setSize((current) =>
      typeof current === "number" && current < MIN_TRANSCRIPT_HEIGHT ? "small" : current,
    );
  const handleDragStart = useEffectEvent((y: number) => {
    dragStart.current = { y, height: currentHeight() };
  });
  const handleDrag = useEffectEvent((y: number) => {
    resizeTo(dragStart.current.height + dragStart.current.y - y);
  });
  const handleDragEnd = useEffectEvent(settle);
  // Window coordinates, because the handle itself moves as the card grows.
  const [resizeGesture] = useState(() =>
    Gesture.Pan()
      .activeOffsetY([-4, 4])
      .failOffsetX([-24, 24])
      .onStart((event) => {
        runOnJS(handleDragStart)(event.absoluteY);
      })
      .onUpdate((event) => {
        runOnJS(handleDrag)(event.absoluteY);
      })
      .onEnd(() => {
        runOnJS(handleDragEnd)();
      }),
  );

  return (
    <View className="mx-1 mb-2 rounded-2xl border border-border bg-sheet-solid px-3 py-1">
      <GestureDetector gesture={resizeGesture}>
        <View collapsable={false}>
          <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={gt`Live voice`}
            accessibilityValue={{
              min: 0,
              max: available,
              now: showsTranscript ? Math.round(transcriptHeight) : 0,
            }}
            accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
            onAccessibilityAction={({ nativeEvent }) => {
              const step =
                nativeEvent.actionName === "increment"
                  ? ACCESSIBILITY_RESIZE_STEP
                  : -ACCESSIBILITY_RESIZE_STEP;
              resizeTo(currentHeight() + step);
              settle();
            }}
            className="h-4 items-center justify-center"
          >
            <View className="h-1 w-9 rounded-full bg-foreground-muted opacity-40" />
          </View>
          <View className="flex-row items-center justify-between">
            <Text className="text-xs text-foreground-muted">{gt`Live voice`}</Text>
            <View className="ml-1 mr-auto flex-row items-center">
              {size !== "small" && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={gt`Show less`}
                  className="size-11 items-center justify-center active:opacity-60"
                  onPress={() => setSize("small")}
                >
                  <SymbolView name="minus" size={17} tintColorClassName="accent-foreground-muted" />
                </Pressable>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={expanded ? gt`Show less` : gt`Show more`}
                className="size-11 items-center justify-center active:opacity-60"
                onPress={() => setSize(expanded || size === "small" ? "normal" : "large")}
              >
                <SymbolView
                  name={
                    expanded
                      ? "arrow.down.right.and.arrow.up.left"
                      : "arrow.up.left.and.arrow.down.right"
                  }
                  size={16}
                  tintColorClassName="accent-foreground-muted"
                />
              </Pressable>
            </View>
            <AstraChat key={threadKey} snapshot={snapshot} />
          </View>
        </View>
      </GestureDetector>
      {showsTranscript && (
        <ScrollView
          ref={scroll}
          style={dragged ? { height: transcriptHeight } : { maxHeight: transcriptHeight }}
          scrollEventThrottle={16}
          onScroll={({ nativeEvent: e }) => {
            atEnd.current =
              e.contentSize.height - e.layoutMeasurement.height - e.contentOffset.y < 40;
          }}
          onLayout={({ nativeEvent }) => {
            shownHeight.current = nativeEvent.layout.height;
            if (atEnd.current) scroll.current?.scrollToEnd({ animated: false });
          }}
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
