import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { requestThreadMessageJump } from "@t3tools/client-runtime/thread-message-jump";
import type { AssistantCitationReference } from "@t3tools/shared/assistantCitations";
import { part, plural, useGT } from "gt-react-native";
import { useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View, type ViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useOpenLinkedThread } from "../features/threads/useOpenLinkedThread";
import { AppText as Text } from "./ui/AppText";
import { GlassSurface } from "./ui/GlassSurface";
import { WindowOverlay } from "./ui/WindowOverlay";

export interface CitationPopoverAnchor {
  readonly x: number;
  readonly y: number;
}

const EDGE = 12;
const GAP = 10;
const SIDE_GAP = 30;
const MAX_WIDTH = 330;
const MIN_SIDE_WIDTH = 220;
const POINTER_SIZE = 16;

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function placePopover(
  anchor: CitationPopoverAnchor,
  window: { width: number; height: number },
  insets: { top: number; right: number; bottom: number; left: number },
  contentHeight: number,
  preferSide: boolean,
) {
  const xMin = insets.left + EDGE;
  const xMax = window.width - insets.right - EDGE;
  const yMin = insets.top + EDGE;
  const yMax = window.height - insets.bottom - EDGE;
  const x = clamp(anchor.x, xMin, xMax);
  const y = clamp(anchor.y, yMin, yMax);
  const roomLeft = x - xMin - SIDE_GAP;
  const roomRight = xMax - x - SIDE_GAP;
  const roomAbove = y - yMin - GAP;
  const roomBelow = yMax - y - GAP;
  const side = preferSide && Math.max(roomLeft, roomRight) >= MIN_SIDE_WIDTH;
  const right = roomRight >= roomLeft;
  const below = roomBelow >= Math.min(contentHeight || 240, 240) || roomBelow >= roomAbove;
  const width = Math.min(MAX_WIDTH, side ? Math.max(roomLeft, roomRight) : xMax - xMin);
  const maxHeight = Math.max(1, side ? yMax - yMin : below ? roomBelow : roomAbove);
  const height = Math.min(contentHeight, maxHeight);
  const left = side
    ? right
      ? x + SIDE_GAP
      : x - SIDE_GAP - width
    : clamp(x - width / 2, xMin, xMax - width);
  const top = side
    ? clamp(y - height / 2, yMin, yMax - height)
    : below
      ? y + GAP
      : y - GAP - height;
  const pointerInset = 20;
  const pointer = side
    ? {
        left: right ? -POINTER_SIZE / 2 : width - POINTER_SIZE / 2,
        top: clamp(y - top - POINTER_SIZE / 2, pointerInset, height - pointerInset - POINTER_SIZE),
      }
    : {
        left: clamp(x - left - POINTER_SIZE / 2, pointerInset, width - pointerInset - POINTER_SIZE),
        top: below ? -POINTER_SIZE / 2 : height - POINTER_SIZE / 2,
      };
  return { left, top, width, maxHeight, pointer };
}

export function AssistantCitationPopover(props: {
  readonly anchor: CitationPopoverAnchor;
  readonly citations: ReadonlyArray<AssistantCitationReference>;
  readonly preferSide?: boolean;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const openLinkedThread = useOpenLinkedThread();
  const insets = useSafeAreaInsets();
  const [window, setWindow] = useState<{ width: number; height: number } | null>(null);
  const [height, setHeight] = useState(0);
  const count = props.citations.length;
  const only = count === 1 ? props.citations[0] : undefined;
  const title = only
    ? gt`Citation ${{ number: only.number }}`
    : gt`${plural({ count }, { one: part`${{ count }} citation`, other: part`${{ count }} citations` })}`;
  const position = window
    ? placePopover(props.anchor, window, insets, height, props.preferSide ?? true)
    : null;

  return (
    <WindowOverlay background={null} onRequestClose={props.onClose}>
      <View className="flex-1" onLayout={({ nativeEvent }) => setWindow(nativeEvent.layout)}>
        <View
          accessible={false}
          importantForAccessibility="no"
          style={StyleSheet.absoluteFill}
          onTouchEnd={props.onClose}
        />
        {position ? (
          <View
            style={{
              position: "absolute",
              left: position.left,
              top: position.top,
              width: position.width,
              opacity: height > 0 ? 1 : 0,
            }}
          >
            <View
              pointerEvents="none"
              className="absolute rounded-xs border border-border bg-glass-fallback"
              style={{
                ...position.pointer,
                width: POINTER_SIZE,
                height: POINTER_SIZE,
                transform: [{ rotate: "45deg" }],
              }}
            />
            <GlassSurface
              className="bg-transparent"
              tintColor={null}
              style={{ maxHeight: position.maxHeight }}
              onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}
            >
              <View className="flex-row items-center justify-between gap-2 ps-4 pe-1">
                <Text
                  accessibilityRole="header"
                  className="text-sm font-t3-semibold text-foreground"
                >
                  {title}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={gt`Close ${{ title }}`}
                  className="size-14 items-center justify-center"
                  onPress={props.onClose}
                >
                  <View className="size-8 items-center justify-center rounded-full bg-foreground/8">
                    <Text className="text-lg text-foreground-muted">×</Text>
                  </View>
                </Pressable>
              </View>
              <ScrollView
                className="shrink"
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 8, gap: 12 }}
              >
                {props.citations.map(({ citation, number, href }, index) => (
                  <View
                    key={href}
                    className={index > 0 ? "gap-2 border-t border-border pt-3" : "gap-2"}
                  >
                    {!only ? (
                      <Text className="text-xs font-t3-semibold text-foreground-muted">
                        {gt`Citation ${{ number }}`}
                      </Text>
                    ) : null}
                    <View className="flex-row gap-2.5">
                      <View className="w-[3px] rounded-full bg-primary" />
                      <Text selectable textRole="body" className="min-w-0 flex-1 text-foreground">
                        {citation.text}
                      </Text>
                    </View>
                    {citation.comment ? (
                      <View className="gap-1 rounded-xl bg-foreground/8 px-3 py-2">
                        <Text className="text-xs font-t3-medium text-foreground-muted">
                          {gt({ context: "noun" })`Comment`}
                        </Text>
                        <Text selectable textRole="body" className="text-foreground">
                          {citation.comment}
                        </Text>
                      </View>
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={gt`Go to message`}
                      className="min-h-14 flex-row items-center gap-1 self-start"
                      onPress={() => {
                        props.onClose();
                        requestThreadMessageJump(scopedThreadKey(citation), citation.messageId);
                        openLinkedThread(citation);
                      }}
                    >
                      <Text className="text-sm font-t3-medium text-foreground-muted">
                        {gt`Go to message`}
                      </Text>
                      <Text
                        accessible={false}
                        importantForAccessibility="no"
                        className="text-foreground-muted"
                      >
                        ↗
                      </Text>
                    </Pressable>
                  </View>
                ))}
              </ScrollView>
            </GlassSurface>
          </View>
        ) : null}
      </View>
    </WindowOverlay>
  );
}

export function AssistantCitationList(props: {
  readonly citations: ReadonlyArray<AssistantCitationReference>;
}) {
  const gt = useGT();
  const trigger = useRef<ViewInstance>(null);
  const [anchor, setAnchor] = useState<CitationPopoverAnchor | null>(null);
  const count = props.citations.length;
  return (
    <>
      <Pressable
        ref={trigger}
        accessibilityRole="button"
        accessibilityState={{ expanded: anchor !== null }}
        className="min-h-11 justify-center self-end"
        onPress={() =>
          trigger.current?.measureInWindow((x, y, width, height) =>
            setAnchor({ x: x + width / 2, y: y + height / 2 }),
          )
        }
      >
        <Text className="rounded-lg bg-foreground/10 px-2.5 py-1.5 text-xs font-t3-medium text-foreground">
          {gt`${plural({ count }, { one: part`${{ count }} citation`, other: part`${{ count }} citations` })}`}
        </Text>
      </Pressable>
      {anchor ? (
        <AssistantCitationPopover
          anchor={anchor}
          citations={props.citations}
          preferSide={false}
          onClose={() => setAnchor(null)}
        />
      ) : null}
    </>
  );
}
