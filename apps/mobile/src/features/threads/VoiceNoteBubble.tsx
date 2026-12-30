import {
  activeVoicePhrase,
  addVoiceTranscript,
  voiceCopyText,
  type VoiceTranscript,
  fetchVoiceNote,
  nextVoiceSpeed,
  voiceNoteBars,
  type VoiceNote,
} from "@t3tools/client-runtime/voice-note";
import { useGT } from "gt-react-native";
import { createContext, useContext, useReducer, type ReactNode, useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";

export const VoiceGroupContext = createContext<{
  rate: number;
  next: () => void;
  report: (result: VoiceTranscript) => void;
  text: string;
} | null>(null);

export function VoiceGroup(props: { ids: readonly string[]; text: string; children: ReactNode }) {
  const [transcripts, report] = useReducer(addVoiceTranscript, new Map<string, string>());
  const [rate, next] = useReducer(nextVoiceSpeed, 1);
  return (
    <VoiceGroupContext
      value={{ rate, next, report, text: voiceCopyText(props.ids, transcripts, props.text) }}
    >
      {props.children}
    </VoiceGroupContext>
  );
}

export function VoiceActions(props: { copy: (text: string) => ReactNode }) {
  const gt = useGT();
  const group = useContext(VoiceGroupContext);
  if (!group) return props.copy("");
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt`Playback speed`}
        accessibilityValue={{ text: group.rate + "×" }}
        className="h-7 min-w-8 items-center justify-center px-1"
        hitSlop={4}
        onPress={group.next}
      >
        <Text className="font-t3-medium text-xs tabular-nums text-foreground-secondary">
          {group.rate}×
        </Text>
      </Pressable>
      {props.copy(group.text)}
    </>
  );
}

export function VoiceNoteBubble(props: {
  readonly url: string;
  readonly playing: boolean;
  readonly busy: boolean;
  readonly failed: boolean;
  readonly duration: number;
  readonly position: number;
  readonly clock: string;
  readonly attachmentId: string;
  readonly onToggle: () => void;
  readonly onSeek: (seconds: number) => void;
  readonly onOpen: () => void;
  readonly onLongPress: (() => void) | undefined;
}) {
  const gt = useGT();
  const report = useContext(VoiceGroupContext)?.report;
  const [attempt, retry] = useState(0);
  const [note, setNote] = useState<VoiceNote | null | undefined>();
  const [width, setWidth] = useState(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- load only the visible recording and discard responses after the row is recycled
  useEffect(() => {
    const controller = new AbortController();
    void fetchVoiceNote(props.url, controller.signal, attempt).then(
      (result) => {
        if (controller.signal.aborted) return;
        setNote(result);
        report?.({ id: props.attachmentId, note: result });
      },
      () => {
        if (!controller.signal.aborted) setNote(null);
      },
    );
    return () => controller.abort();
  }, [props.url, attempt, report, props.attachmentId]);
  const current =
    note && (props.playing || props.position > 0) ? activeVoicePhrase(note, props.position) : -1;
  const progress = props.position / props.duration;
  return (
    <View
      style={{
        maxWidth: "100%",
        width: 370,
        backgroundColor: "#356ef9",
        overflow: "hidden",
        borderRadius: 16,
        paddingHorizontal: 12,
        paddingVertical: 10,
        gap: 6,
      }}
    >
      <Svg
        width="100%"
        height="100%"
        pointerEvents="none"
        style={{ position: "absolute", top: 0, left: 0 }}
      >
        <Defs>
          <LinearGradient id="voice" x1="0%" y1="25%" x2="100%" y2="75%">
            <Stop offset="0%" stopColor="#2655da" />
            <Stop offset="75%" stopColor="#356ef9" />
            <Stop offset="100%" stopColor="#366af2" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#voice)" />
      </Svg>
      <View className="flex-row items-center gap-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            props.playing ? gt`Pause audio` : props.failed ? gt`Retry audio` : gt`Play audio`
          }
          accessibilityState={{ busy: props.busy }}
          onPress={props.onToggle}
          onLongPress={props.onLongPress}
          hitSlop={5}
          className="size-9 items-center justify-center rounded-full bg-white active:opacity-70"
        >
          <SymbolView
            name={props.playing ? "pause.fill" : props.failed ? "arrow.clockwise" : "play.fill"}
            size={16}
            tintColor="#3164ed"
          />
        </Pressable>
        <Pressable
          hitSlop={{ top: 4, bottom: 4 }}
          className="h-9 min-w-0 flex-1 flex-row items-center justify-center gap-px"
          accessibilityRole="adjustable"
          accessibilityLabel={gt`Audio`}
          accessibilityValue={{ text: props.clock }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={(event) =>
            props.onSeek(props.position + (event.nativeEvent.actionName === "increment" ? 5 : -5))
          }
          onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
          onPress={(event) => {
            if (width > 0) props.onSeek((event.nativeEvent.locationX / width) * props.duration);
          }}
        >
          {note ? (
            note.peaks.map((peak, index) => (
              <View
                key={voiceNoteBars[index]}
                pointerEvents="none"
                style={{
                  flex: 1,
                  borderRadius: 2,
                  height: 3 + peak * 23,
                  backgroundColor: "#fff",
                  opacity: index / note.peaks.length < progress ? 1 : 0.32,
                }}
              />
            ))
          ) : (
            <SymbolView name="waveform" size={24} tintColor="#ffffff" />
          )}
        </Pressable>
        <Pressable onPress={props.onOpen} onLongPress={props.onLongPress} hitSlop={6}>
          <Text className="font-mono text-xs tabular-nums text-[#e4edff]">{props.clock}</Text>
        </Pressable>
      </View>
      {note ? (
        <Text className="text-[15px] leading-[21px] text-[#d2dfff]">
          {note.phrases.map((phrase, index) => (
            <Text
              key={`${phrase.start}:${phrase.text}`}
              accessibilityRole="button"
              onPress={() => props.onSeek(phrase.start)}
              style={{
                color: index === current ? "white" : "#d2dfff",
                backgroundColor: index === current ? "#ffffff26" : "transparent",
              }}
            >
              {index ? " " : ""}
              {phrase.text}
            </Text>
          ))}
        </Text>
      ) : note === null ? (
        <Pressable
          onPress={() => {
            setNote(undefined);
            retry((value) => value + 1);
          }}
        >
          <Text className="text-sm text-white underline">
            {gt`Transcript`} · {gt`Retry`}
          </Text>
        </Pressable>
      ) : (
        <Text className="text-sm text-white">{gt`Transcribing`}…</Text>
      )}
    </View>
  );
}
