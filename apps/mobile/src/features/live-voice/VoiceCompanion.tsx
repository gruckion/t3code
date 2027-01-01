import {
  buildVoiceTimeline,
  subscribeVoiceMessages,
  voiceActivity,
  voiceMessages,
  type LiveVoiceSnapshot,
  type VoiceTimelineEntry,
} from "@t3tools/client-runtime/live-voice";
import { useGT } from "gt-react-native";
import {
  memo,
  type ComponentRef,
  type Ref,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import {
  COMPOSER_BOTTOM_GUTTER,
  useComposerBottomInset,
  useComposerChrome,
} from "../../components/ComposerSurface";
import { SymbolView } from "../../components/ui/AppSymbol";
import { ControlPill } from "../../components/ui/ControlPill";
import { useBarInset } from "../../components/ui/useBarInset";
import { usePageKeyboardHeight } from "../keyboard/usePageKeyboardHeight";
import { AppText as Text } from "../../components/ui/AppText";
import { liveVoicePlaybackLevel } from "./liveVoice";
import { watchPlaybackLevel } from "./playbackLevel";
import { VoiceWorkBlock } from "./VoiceWorkBlock";

/** Releasing the handle below this height collapses the transcript. */
const MIN_TRANSCRIPT_HEIGHT = 56;
const ACCESSIBILITY_RESIZE_STEP = 80;
/** The card without its transcript: header row 44, padding 8, borders 2. */
const CARD_CHROME = 54;
/** The compact composer row 44, the composer's top padding 6, this card's bottom margin 8, a gap 8. */
const COMPOSER_CHROME = 66;

/** Louder speech stretches the symbol up to this much beyond its resting height. */
const PLAYBACK_STRETCH = 0.5;
const PLAYBACK_TIMING = { duration: 120, easing: Easing.out(Easing.quad) };

const PlaybackWaveform = memo(function PlaybackWaveform({
  threadKey,
  live,
}: {
  threadKey: string;
  live: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const level = useSharedValue(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Samples the native WebRTC playback level while this symbol is on screen.
  useEffect(() => {
    if (!live || reducedMotion) return;
    const stop = watchPlaybackLevel(
      () => liveVoicePlaybackLevel(threadKey),
      (next) => level.set(withTiming(next, PLAYBACK_TIMING)),
    );
    return () => {
      stop();
      level.set(withTiming(0, PLAYBACK_TIMING));
    };
  }, [level, live, reducedMotion, threadKey]);
  const style = useAnimatedStyle(() => ({
    transform: [{ scaleY: 1 + level.get() * PLAYBACK_STRETCH }],
  }));
  return (
    <Animated.View pointerEvents="none" style={style}>
      <SymbolView name="waveform" size={15} tintColorClassName="accent-foreground-muted" />
    </Animated.View>
  );
});

type WorkDisclosure = Readonly<Record<string, boolean>>;

// Mounted only while shown, so reopening it starts at the latest line.
function VoiceTranscript({
  threadKey,
  timeline,
  style,
  work,
  onWorkChange,
  onHeight,
}: {
  threadKey: string;
  timeline: readonly VoiceTimelineEntry[];
  style: { height: number } | { maxHeight: number };
  work: WorkDisclosure;
  onWorkChange: (next: WorkDisclosure) => void;
  onHeight: (height: number) => void;
}) {
  const gt = useGT();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const metrics = useRef({ offset: 0, viewport: 0, content: 0 });
  const atEnd = useRef(true);
  const disclosing = useRef(false);
  const [showsJump, setShowsJump] = useState(false);
  const follow = (next: boolean) => {
    atEnd.current = next;
    setShowsJump(!next);
  };
  const measureEnd = () => {
    const { offset, viewport, content } = metrics.current;
    const end = Math.max(0, content - viewport);
    follow(end - Math.min(offset, end) < 40);
  };
  const scrollToEnd = () => scroll.current?.scrollToEnd({ animated: false });
  // Opening work grows the content under the finger. Keep the tapped row in place.
  const holdPosition = () => {
    disclosing.current = true;
  };
  return (
    <View>
      <ScrollView
        ref={scroll}
        style={style}
        scrollEventThrottle={16}
        onScroll={({ nativeEvent: e }) => {
          metrics.current = {
            offset: e.contentOffset.y,
            viewport: e.layoutMeasurement.height,
            content: e.contentSize.height,
          };
          measureEnd();
        }}
        onLayout={({ nativeEvent }) => {
          metrics.current.viewport = nativeEvent.layout.height;
          onHeight(nativeEvent.layout.height);
          if (atEnd.current) scrollToEnd();
          else measureEnd();
        }}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={(_width, content) => {
          metrics.current.content = content;
          if (disclosing.current || !atEnd.current) measureEnd();
          else scrollToEnd();
          disclosing.current = false;
        }}
      >
        {timeline.length === 0 && (
          <Text className="py-2 text-sm text-foreground-muted">{gt`No transcript yet.`}</Text>
        )}
        {timeline.map((entry) => {
          if (entry.kind === "work") {
            const expanded = work[entry.id] ?? false;
            return (
              <VoiceWorkBlock
                key={entry.id}
                threadKey={threadKey}
                items={entry.items}
                running={entry.running}
                durationMs={entry.durationMs}
                expanded={expanded}
                onToggle={() => {
                  holdPosition();
                  onWorkChange({ ...work, [entry.id]: !expanded });
                }}
                onToggleResult={holdPosition}
              />
            );
          }
          return entry.message.role === "user" ? (
            <View
              key={entry.id}
              className="mt-2 max-w-[85%] self-end rounded-[20px] bg-user-bubble px-3.5 py-2.5"
            >
              <Text className="text-sm text-user-bubble-foreground">{entry.message.text}</Text>
            </View>
          ) : (
            <Text key={entry.id} className="mt-2 max-w-[95%] self-start text-sm text-foreground">
              {entry.message.text}
            </Text>
          );
        })}
      </ScrollView>
      {showsJump && (
        <View className="absolute bottom-1 self-center">
          <ControlPill
            accessibilityLabel={gt`Scroll to end`}
            className="size-11 border border-border bg-glass-fallback shadow-md shadow-black/10"
            icon={{ ios: "chevron.down", android: "keyboard_arrow_down" }}
            onPress={() => {
              follow(true);
              scrollToEnd();
            }}
          />
        </View>
      )}
    </View>
  );
}

export type VoiceCompanionHandle = {
  readonly showTranscript: () => void;
};

export function VoiceCompanion({
  ref,
  threadKey,
  snapshot,
  onClose,
}: {
  ref: Ref<VoiceCompanionHandle>;
  threadKey: string;
  snapshot: LiveVoiceSnapshot;
  onClose: (() => void) | null;
}) {
  const gt = useGT();
  const [size, setSize] = useState<"small" | "normal" | "large" | number>(
    onClose ? "large" : "normal",
  );
  const [work, setWork] = useState<WorkDisclosure>({});
  useImperativeHandle(
    ref,
    () => ({
      showTranscript: () => setSize("large"),
    }),
    [],
  );
  const { height } = useWindowDimensions();
  const workHistory = useSyncExternalStore(subscribeVoiceMessages, () => voiceActivity(threadKey));
  const messages = useSyncExternalStore(subscribeVoiceMessages, () => voiceMessages(threadKey));
  const { investigating } = snapshot;
  const timeline = useMemo(
    () => buildVoiceTimeline(messages, workHistory, investigating),
    [messages, workHistory, investigating],
  );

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
  const showsTranscript =
    size === "large" || dragged || (size === "normal" && (timeline.length > 0 || onClose !== null));

  const shownHeight = useRef(0);
  const dragStart = useRef({ y: 0, height: 0 });
  const currentHeight = () => (showsTranscript ? shownHeight.current : 0);
  const resizeTo = (next: number) => setSize(Math.min(Math.max(next, 0), available));
  const settle = () =>
    setSize((current) =>
      typeof current === "number" && current < MIN_TRANSCRIPT_HEIGHT ? "small" : current,
    );
  const toggle = () => setSize(showsTranscript ? "small" : "large");
  const handleDoubleTap = useEffectEvent(toggle);
  const handleDragStart = useEffectEvent((y: number) => {
    dragStart.current = { y, height: currentHeight() };
  });
  const handleDrag = useEffectEvent((y: number) => {
    resizeTo(dragStart.current.height + dragStart.current.y - y);
  });
  const handleDragEnd = useEffectEvent(settle);
  // Window coordinates, because the handle itself moves as the card grows.
  const [handleGesture] = useState(() =>
    Gesture.Race(
      Gesture.Pan()
        // The usual touch slop, so an unsteady double tap does not start a resize.
        .activeOffsetY([-8, 8])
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
      Gesture.Tap()
        .numberOfTaps(2)
        .maxDelay(300)
        .onEnd(() => {
          runOnJS(handleDoubleTap)();
        }),
    ),
  );

  return (
    <View className="mx-1 mb-2 rounded-2xl border border-border bg-sheet-solid px-3 py-1">
      <View className="h-11 flex-row items-center">
        <View className="flex-1" />
        <GestureDetector gesture={handleGesture}>
          <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={gt`Live voice`}
            accessibilityValue={{
              min: 0,
              max: available,
              now: showsTranscript ? Math.round(transcriptHeight) : 0,
            }}
            accessibilityActions={[
              { name: "activate", label: showsTranscript ? gt`Show less` : gt`Show more` },
              { name: "increment" },
              { name: "decrement" },
            ]}
            // VoiceOver's double tap. TalkBack sends the activate action instead.
            onAccessibilityTap={toggle}
            onAccessibilityAction={({ nativeEvent }) => {
              if (nativeEvent.actionName === "activate") {
                toggle();
                return;
              }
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
            <PlaybackWaveform threadKey={threadKey} live={!onClose} />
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
        <VoiceTranscript
          threadKey={threadKey}
          timeline={timeline}
          style={dragged ? { height: transcriptHeight } : { maxHeight: transcriptHeight }}
          work={work}
          onWorkChange={setWork}
          onHeight={(next) => {
            shownHeight.current = next;
          }}
        />
      )}
    </View>
  );
}
