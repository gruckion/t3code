import {
  subscribeVoiceMessages,
  voiceMessages,
  type LiveVoiceSnapshot,
} from "@t3tools/client-runtime/live-voice";
import { useGT } from "gt-react-native";
import {
  memo,
  type ComponentRef,
  type Ref,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { runOnJS, useReducedMotion } from "react-native-reanimated";
import {
  COMPOSER_BOTTOM_GUTTER,
  useComposerBottomInset,
  useComposerChrome,
} from "../../components/ComposerSurface";
import { SymbolView } from "../../components/ui/AppSymbol";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { WorkspaceInspectorSheet } from "../layout/workspace-inspector-sheet";
import { useBarInset } from "../../components/ui/useBarInset";
import { usePageKeyboardHeight } from "../keyboard/usePageKeyboardHeight";
import { AppText as Text } from "../../components/ui/AppText";
import { VoiceWorkFeed } from "./VoiceWorkFeed";

/** Releasing the handle below this height collapses the transcript. */
const MIN_TRANSCRIPT_HEIGHT = 56;
const ACCESSIBILITY_RESIZE_STEP = 80;
/** The card without its transcript: header row 44, padding 8, borders 2. */
const CARD_CHROME = 54;
/** The compact composer row 44, the composer's top padding 6, this card's bottom margin 8, a gap 8. */
const COMPOSER_CHROME = 66;

const PlaybackWaveform = memo(function PlaybackWaveform() {
  const reducedMotion = useReducedMotion();
  return (
    <View pointerEvents="none" className="size-[15px] flex-row items-center justify-center gap-px">
      {[7, 12, 15, 11, 8].map((height, index) => (
        <Animated.View
          key={height}
          className="w-0.5 rounded-full bg-foreground"
          style={{
            height,
            ...(!reducedMotion && {
              animationName: {
                from: { transform: [{ scaleY: 0.35 }] },
                to: { transform: [{ scaleY: 1 }] },
              },
              animationDuration: 280,
              animationDelay: -index * 110,
              animationDirection: "alternate",
              animationIterationCount: "infinite",
            }),
          }}
        />
      ))}
    </View>
  );
});

export function VoiceCompanion({
  ref,
  threadKey,
  snapshot,
  onClose,
}: {
  ref: Ref<{ toggleTranscript: () => void }>;
  threadKey: string;
  snapshot: LiveVoiceSnapshot;
  onClose: (() => void) | null;
}) {
  const gt = useGT();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [size, setSize] = useState<"small" | "normal" | "large" | number>(
    onClose ? "large" : "normal",
  );
  useImperativeHandle(
    ref,
    () => ({
      toggleTranscript: () => setSize((current) => (current === "small" ? "large" : "small")),
    }),
    [],
  );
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
  const showsTranscript =
    size !== "small" && (expanded || dragged || messages.length > 0 || onClose !== null);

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
      <View className="h-11 flex-row items-center">
        <View className="flex-1 flex-row items-center -ml-2">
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
        <GestureDetector gesture={resizeGesture}>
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
            collapsable={false}
            className="h-11 w-16 flex-row items-center justify-center gap-1"
          >
            <View className="h-0.5 w-3 rounded-full bg-foreground-muted opacity-40" />
            {!onClose && snapshot.assistantPlaying ? (
              <PlaybackWaveform />
            ) : (
              <SymbolView name="waveform" size={15} tintColorClassName="accent-foreground-muted" />
            )}
            <View className="h-0.5 w-3 rounded-full bg-foreground-muted opacity-40" />
          </View>
        </GestureDetector>
        <View className="flex-1 flex-row items-center justify-end -mr-2">
          {onClose ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Close`}
              className="size-11 items-center justify-center active:opacity-60"
              onPress={onClose}
            >
              <SymbolView name="xmark" size={17} tintColorClassName="accent-foreground-muted" />
            </Pressable>
          ) : snapshot.investigating ? (
            <View
              accessible
              accessibilityLabel={gt`Thinking…`}
              accessibilityLiveRegion="polite"
              className="h-11 flex-1"
            />
          ) : null}
        </View>
      </View>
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
          {messages.length === 0 && (
            <Text className="py-2 text-sm text-foreground-muted">{gt`No transcript yet.`}</Text>
          )}
          {messages.map((message) =>
            message.role === "user" ? (
              <View
                key={message.id}
                className="mt-2 max-w-[85%] self-end rounded-[20px] bg-user-bubble px-3.5 py-2.5"
              >
                <Text className="text-sm text-user-bubble-foreground">{message.text}</Text>
              </View>
            ) : (
              <Text
                key={message.id}
                className="mt-2 max-w-[95%] self-start text-sm text-foreground"
              >
                {message.text}
              </Text>
            ),
          )}
        </ScrollView>
      )}
    </View>
  );
}

export function VoiceWorkSheet({
  threadKey,
  snapshot,
  onClose,
}: {
  threadKey: string;
  snapshot: LiveVoiceSnapshot;
  onClose: () => void;
}) {
  const gt = useGT();
  return (
    <WorkspaceInspectorSheet
      open
      onClose={onClose}
      content={{
        active: "work",
        panes: [
          {
            key: "work",
            render: () => (
              <View className="flex-1 bg-background">
                <SheetHeader title={gt`Work`} presentation="inline" onClose={onClose} />
                <VoiceWorkFeed threadKey={threadKey} snapshot={snapshot} />
              </View>
            ),
          },
        ],
      }}
    />
  );
}
