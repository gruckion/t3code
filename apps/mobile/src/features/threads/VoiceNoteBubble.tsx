import {
  activeVoicePhrase,
  fetchVoiceNote,
  nextVoiceSpeed,
  type VoiceNote,
} from "@t3tools/client-runtime/voice-note";
import { useGT } from "gt-react-native";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { CopyTextButton } from "./CopyTextButton";

const barKeys = Array.from({ length: 36 }, (_, index) => `bar-${index}`);

export function VoiceNoteBubble(props: {
  readonly url: string;
  readonly playing: boolean;
  readonly busy: boolean;
  readonly failed: boolean;
  readonly duration: number;
  readonly position: number;
  readonly clock: string;
  readonly rate: number;
  readonly onSpeed: (rate: number) => void;
  readonly onToggle: () => void;
  readonly onSeek: (seconds: number) => void;
  readonly onOpen: () => void;
  readonly onLongPress: (() => void) | undefined;
}) {
  const gt = useGT();
  const [attempt, retry] = useState(0);
  const [note, setNote] = useState<VoiceNote | null | undefined>();
  const [width, setWidth] = useState(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- load only the visible recording and discard responses after the row is recycled
  useEffect(() => {
    const controller = new AbortController();
    void fetchVoiceNote(props.url, controller.signal, attempt).then(
      (result) => {
        if (!controller.signal.aborted) setNote(result);
      },
      () => {
        if (!controller.signal.aborted) setNote(null);
      },
    );
    return () => controller.abort();
  }, [props.url, attempt]);
  const current =
    note && (props.playing || props.position > 0) ? activeVoicePhrase(note, props.position) : -1;
  const progress = props.position / props.duration;
  return (
    <View
      style={{
        maxWidth: "100%",
        width: 460,
        backgroundColor: "#3164ed",
        borderRadius: 19,
        paddingHorizontal: 14,
        paddingVertical: 10,
        gap: 8,
      }}
    >
      <View className="flex-row items-center gap-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            props.playing ? gt`Pause audio` : props.failed ? gt`Retry audio` : gt`Play audio`
          }
          accessibilityState={{ busy: props.busy }}
          onPress={props.onToggle}
          onLongPress={props.onLongPress}
          className="size-10 items-center justify-center rounded-full bg-white active:opacity-70"
        >
          <SymbolView
            name={props.playing ? "pause.fill" : props.failed ? "arrow.clockwise" : "play.fill"}
            size={18}
            tintColor="#3164ed"
          />
        </Pressable>
        <Pressable
          className="h-11 min-w-0 flex-1 flex-row items-center justify-between"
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
                key={barKeys[index]}
                pointerEvents="none"
                style={{
                  width: "2%",
                  maxWidth: 3,
                  borderRadius: 2,
                  height: 3 + peak * 24,
                  backgroundColor: "#fff",
                  opacity: index / note.peaks.length < progress ? 1 : 0.36,
                }}
              />
            ))
          ) : (
            <SymbolView name="waveform" size={24} tintColor="#ffffff" />
          )}
        </Pressable>
        <Pressable onPress={props.onOpen} onLongPress={props.onLongPress} hitSlop={6}>
          <Text className="text-xs tabular-nums text-white">{props.clock}</Text>
        </Pressable>
      </View>
      {note ? (
        <Text className="text-base leading-6 text-white">
          {note.phrases.map((phrase, index) => (
            <Text
              key={`${phrase.start}:${phrase.text}`}
              accessibilityRole="button"
              onPress={() => props.onSeek(phrase.start)}
              style={{
                color: "white",
                backgroundColor: index === current ? "#ffffff38" : "transparent",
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
      <View className="flex-row items-center gap-2">
        <SymbolView name="mic" size={14} tintColor="#ffffff" />
        <Text className="flex-1 text-xs text-white">{gt`Voice`}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Playback speed`}
          accessibilityValue={{ text: `${props.rate}×` }}
          className="rounded-full bg-white/15 px-2 py-1"
          hitSlop={6}
          onPress={() => props.onSpeed(nextVoiceSpeed(props.rate))}
        >
          <Text className="text-xs text-white">{props.rate}×</Text>
        </Pressable>
        {note ? (
          <CopyTextButton
            accessibilityLabel={gt`Copy message`}
            text={note.phrases.map((p) => p.text).join(" ")}
            tintColor="#ffffff"
            copiedTintColor="#ffffff"
            buttonSize={32}
            iconSize={16}
          />
        ) : null}
      </View>
    </View>
  );
}
