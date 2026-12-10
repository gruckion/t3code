import type { LiveVoiceSnapshot } from "@t3tools/client-runtime/live-voice";
import { useGT } from "gt-react-native";
import { View } from "react-native";
import type { SharedValue } from "react-native-reanimated";

import { AppText as Text } from "../../components/ui/AppText";
import { CompactVoiceWaveform, VoiceActionButton } from "../voice-input/ComposerDictationControl";

/** Replaces the composer input while Live voice runs. */
export function LiveVoiceBar(props: {
  readonly audioLevels: SharedValue<ReadonlyArray<number>>;
  readonly snapshot: LiveVoiceSnapshot;
  readonly onToggleMute: () => void;
  readonly onEnd: () => void;
}) {
  const gt = useGT();
  const { snapshot } = props;
  const transcript = `${snapshot.transcript.committed}${snapshot.transcript.tentative}`.trim();
  const status =
    snapshot.state === "preparing"
      ? gt`Getting the live voice model ready…`
      : snapshot.muted
        ? gt`Muted`
        : snapshot.state === "working"
          ? gt`Working…`
          : snapshot.state === "speaking"
            ? gt`Speaking…`
            : gt`Listening…`;
  return (
    <View className="h-11 min-w-0 flex-row items-center">
      <VoiceActionButton
        accessibilityLabel={gt`End Live voice`}
        icon="xmark"
        onPress={props.onEnd}
      />
      <View className="w-12 items-center" style={{ opacity: snapshot.muted ? 0.3 : 1 }}>
        <CompactVoiceWaveform audioLevels={props.audioLevels} />
      </View>
      <Text
        accessibilityLiveRegion="polite"
        className={
          transcript
            ? "min-w-0 flex-1 px-1 text-sm text-foreground"
            : "min-w-0 flex-1 px-1 text-sm text-foreground-muted"
        }
        ellipsizeMode="head"
        numberOfLines={1}
      >
        {transcript || status}
      </Text>
      <VoiceActionButton
        accessibilityLabel={snapshot.muted ? gt`Unmute microphone` : gt`Mute microphone`}
        icon={snapshot.muted ? "mic.slash" : "mic"}
        onPress={props.onToggleMute}
      />
    </View>
  );
}
