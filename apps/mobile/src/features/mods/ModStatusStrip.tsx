import { MOD_SURFACE_PROPS, sessionModeShape } from "@t3tools/client-runtime/state/mod-ui-tree";
import { useGT } from "gt-react-native";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import * as Dialog from "../../components/ui/Dialog";
import { ModSurface } from "./ModSurface";
import { useHookedFor, useInstanceInvalidation, useModUiThread } from "./ModUiThread";

const LOG_LINE_MS = 10_000;

/**
 * A Claude thread's mod status above the composer, as Desktop's footer strip shows it beside
 * the model picker: each mod's status line and its latest log line (for 10 s), then the mods'
 * SessionMode chip. A tap on the lines shows them all, whole.
 */
export function ModStatusStrip() {
  const gt = useGT();
  const thread = useModUiThread();
  const view = thread === null ? null : thread.view;
  const chipSeq = useInstanceInvalidation(view, { component: "SessionMode" });
  // Desktop stops asking for the chip while no mod hooks SessionMode.
  const isChipHooked = useHookedFor(thread, "SessionMode", chipSeq);
  const chipInvalidation = useInstanceInvalidation(view, {
    component: "SessionMode",
    instanceId: "session-mode",
  });
  const [isChipShown, setChipShown] = useState(false);
  const log = view === null ? null : view.log;
  const logSeq = log === null ? 0 : log.seq;
  const [expiredLogSeq, setExpiredLogSeq] = useState(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A mod's log line shows for 10 s; this timer hides it.
  useEffect(() => {
    if (logSeq === 0) return undefined;
    const timer = setTimeout(() => setExpiredLogSeq(logSeq), LOG_LINE_MS);
    return () => clearTimeout(timer);
  }, [logSeq]);
  if (thread === null || view === null) return null;
  const lines = [
    ...view.statuses,
    ...(log === null || log.seq === expiredLogSeq ? [] : [{ plugin: log.plugin, text: log.text }]),
  ];
  const hasChip = isChipHooked !== false;
  const isEmpty = lines.length === 0 && !(hasChip && isChipShown);
  return (
    // Kept mounted while empty: the chip asks its mod even while it draws nothing.
    <View
      className="shrink-0 flex-row items-center gap-3 px-5"
      style={isEmpty ? { height: 0, overflow: "hidden" } : { paddingBottom: 8 }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={lines.map((line) => `${line.plugin}: ${line.text}`).join(". ")}
        accessibilityHint={gt`Shows every mod status line`}
        disabled={lines.length === 0}
        onPress={() =>
          Dialog.alert(
            gt`Mod status`,
            lines.map((line) => `${line.plugin}\n${line.text}`).join("\n\n"),
          )
        }
        className="min-w-0 flex-1 active:opacity-60"
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          scrollEnabled={false}
          contentContainerClassName="items-baseline gap-3"
        >
          {lines.map((line) => (
            <View key={line.plugin} className="flex-row items-baseline gap-1">
              <Text className="text-xs text-foreground-muted" numberOfLines={1}>
                {line.plugin}
              </Text>
              <Text
                className="text-[13px] leading-[17px] text-foreground-secondary"
                numberOfLines={1}
                style={{ maxWidth: 260 }}
              >
                {line.text}
              </Text>
            </View>
          ))}
        </ScrollView>
      </Pressable>
      {hasChip ? (
        <View
          style={isChipShown ? { maxWidth: 200, flexShrink: 1 } : { width: 0, overflow: "hidden" }}
        >
          <Chip onShown={setChipShown} seq={chipSeq} invalidation={chipInvalidation} />
        </View>
      ) : null}
    </View>
  );
}

/** Desktop's SessionMode chip: the mods' buttons, then their words, on one line. */
function Chip(props: {
  readonly onShown: (isShown: boolean) => void;
  readonly seq: number;
  readonly invalidation: number;
}) {
  const thread = useModUiThread();
  if (thread === null) return null;
  return (
    <ModSurface
      environmentId={thread.environmentId}
      threadId={thread.threadId}
      component="SessionMode"
      instanceId="session-mode"
      propsOf={MOD_SURFACE_PROPS.SessionMode}
      shapeTree={sessionModeShape}
      invalidation={props.invalidation}
      onDrawnChange={props.onShown}
      onHooked={(isHooked) => thread.hooked.note("SessionMode", isHooked, props.seq)}
    />
  );
}
