import type { VoiceActivity } from "@t3tools/client-runtime/live-voice";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { formatWholeSecondsDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { useGT, useLocale, useMessages } from "gt-react-native";
import { memo, useState } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import { useResolveClassNames } from "uniwind";

import { AppText as Text } from "../../components/ui/AppText";
import { resolveScaledTextRole } from "../../lib/appearancePreferences";
import { copyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import { deriveThreadWorkLogSizing } from "../../lib/layout";
import { tryOpenWebLink } from "../../lib/openExternalUrl";
import { SelectableMarkdownText } from "../../native/SelectableMarkdownText";
import { useMarkdownPreviewStyles } from "../files/FileMarkdownPreview";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import {
  ShimmeringWorkContent,
  ThreadDisclosureChevron,
  ThreadWorkLog,
} from "../threads/thread-work-log";
import type { ThreadWorkGroupScrollPosition } from "../threads/thread-feed-scroll-position";
import { voiceWorkActivity } from "./voiceWorkActivity";

// ThreadWorkLog keeps these for grouped calls and media. Voice work has neither.
const NO_SCROLL_POSITIONS = new Map<string, ThreadWorkGroupScrollPosition>();
const NO_ROW_HEIGHTS = new Map<string, number>();
const ignore = () => undefined;
const renderNothing = () => null;

/** The work-log parts take a color value, not a class name. */
function useIconSubtleColor() {
  return useResolveClassNames("text-icon-subtle").color ?? "transparent";
}

const VoiceWorkMessage = memo(function VoiceWorkMessage({ text }: { readonly text: string }) {
  const { appearance } = useAppearancePreferences();
  const { nativeTextStyle } = useMarkdownPreviewStyles();
  return (
    <SelectableMarkdownText
      markdown={text}
      localFileLinks={false}
      textStyle={{
        ...nativeTextStyle,
        ...resolveScaledTextRole("footnote", appearance.baseFontSize),
      }}
      onLinkPress={(href) => void tryOpenWebLink(href, "markdown-link")}
    />
  );
});

const VoiceWorkTool = memo(function VoiceWorkTool({
  item,
  environmentId,
  onToggle,
}: {
  readonly item: VoiceActivity;
  readonly environmentId: EnvironmentId;
  readonly onToggle: () => void;
}) {
  const resolve = useMessages();
  const locale = useLocale();
  const iconSubtleColor = useIconSubtleColor();
  const { appearance, themeAppearance } = useAppearancePreferences();
  const { fontScale } = useWindowDimensions();
  const [expanded, setExpanded] = useState(false);
  const activity = voiceWorkActivity(item, resolve, locale);
  if (!activity) return null;
  return (
    <ThreadWorkLog
      continuesWorkLog
      activities={[activity]}
      anchorKey={activity.id}
      environmentId={environmentId}
      copiedRowId={null}
      expandedRows={{ [activity.id]: expanded }}
      rowSizing={deriveThreadWorkLogSizing({ baseFontSize: appearance.baseFontSize, fontScale })}
      scrollPositions={NO_SCROLL_POSITIONS}
      expandedRowHeights={NO_ROW_HEIGHTS}
      iconSubtleColor={iconSubtleColor}
      edgeFadeColor="transparent"
      themeAppearance={themeAppearance}
      onGroupResize={ignore}
      onCopyRow={({ row }) =>
        copyTextWithHaptic(row.getCopyText(), { target: "voice-work-row", feedback: "selection" })
      }
      onToggleRow={() => {
        onToggle();
        setExpanded((current) => !current);
      }}
      renderImage={renderNothing}
      renderReasoning={renderNothing}
      onPressPreview={ignore}
    />
  );
});

/** The work behind a spoken answer, folded into the live transcript like a turn in a thread. */
export function VoiceWorkBlock({
  threadKey,
  items,
  running,
  durationMs,
  expanded,
  onToggle,
  onToggleResult,
}: {
  readonly threadKey: string;
  readonly items: readonly VoiceActivity[];
  readonly running: boolean;
  readonly durationMs: number | null;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly onToggleResult: () => void;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const iconSubtleColor = useIconSubtleColor();
  const owner = parseScopedThreadKey(threadKey);
  // A request the user already spoke can be all there is until the first step arrives.
  const canExpand = items.length > 0;
  if (!owner || (!canExpand && !running)) return null;
  const label = running
    ? gt`Working…`
    : durationMs === null
      ? gt`Worked`
      : gt`Worked for ${{ duration: formatWholeSecondsDuration(durationMs, resolve) }}`;
  return (
    <View className="mt-2">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{
          expanded: canExpand && expanded,
          disabled: !canExpand,
          busy: running,
        }}
        disabled={!canExpand}
        className="min-h-11 max-w-full flex-row items-center gap-1.5 self-start active:opacity-60"
        onPress={onToggle}
      >
        {running ? (
          <ShimmeringWorkContent
            className="flex-none"
            icon="brain"
            iconSubtleColor={iconSubtleColor}
            label={label}
            showIcon
          />
        ) : (
          <Text className="shrink font-t3-medium text-sm tabular-nums text-foreground-muted">
            {label}
          </Text>
        )}
        {canExpand && (
          <ThreadDisclosureChevron
            expanded={expanded}
            collapsedDirection="right"
            size={11}
            tintColor={iconSubtleColor}
          />
        )}
      </Pressable>
      {canExpand && expanded && (
        <View className="ml-1 gap-1.5 border-l border-border pl-3">
          {items.map((item) =>
            item.kind === "tool" ? (
              <VoiceWorkTool
                key={`tool:${item.id}`}
                item={item}
                environmentId={owner.environmentId}
                onToggle={onToggleResult}
              />
            ) : item.kind === "request" ? (
              <Text key={`request:${item.id}`} className="text-sm text-foreground-muted">
                {item.text}
              </Text>
            ) : (
              <VoiceWorkMessage key={`response:${item.id}`} text={item.text} />
            ),
          )}
        </View>
      )}
    </View>
  );
}
