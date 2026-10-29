import { useAtomValue } from "@effect/atom-react";
import { READ_ALOUD_SPEEDS, type EnvironmentId, type ThreadId } from "@t3tools/contracts";
import * as Haptics from "expo-haptics";
import { Pressable, type ColorValue } from "react-native";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../components/ui/AppSymbol";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { readAloudEnvironment } from "../../state/readAloud";
import { serverEnvironment } from "../../state/server";
import {
  startReadAloud,
  stopReadAloud,
  toggleReadAloud,
  useReadAloudStatus,
} from "./readAloudSession";

const LONG_PRESS_MS = 600;

/** Tap plays or pauses; holding regenerates the audio instead of using the cached copy. */
export function ReadAloudButton(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly messageId: string;
  readonly markdown: string;
  readonly iconColor: ColorValue;
}) {
  const allowed = useAtomValue(readAloudEnvironment.synthesize.permissionAtom(props.environmentId));
  const config = useAtomValue(serverEnvironment.configValueAtom(props.environmentId));
  const threadKey = scopedThreadKey(props.environmentId, props.threadId);
  const status = useReadAloudStatus(threadKey, props.messageId);
  // Servers without read aloud leave out its key report.
  if (!allowed || config === null || config.readAloudEnvironmentKeys === undefined) return null;

  const speed = config.settings.readAloud.speed;
  const start = (regenerate: boolean) => {
    void Haptics.selectionAsync();
    startReadAloud({
      environmentId: props.environmentId,
      threadKey,
      messageId: props.messageId,
      markdown: props.markdown,
      regenerate,
      playbackRate: READ_ALOUD_SPEEDS.find((option) => option.value === speed)?.playbackRate ?? 1,
    });
  };
  const label =
    status === "playing"
      ? "Pause reading"
      : status === "paused"
        ? "Resume reading"
        : status === "loading"
          ? "Preparing audio"
          : status === "confirming"
            ? "Confirm to read this long reply"
            : "Read aloud";

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={status === null ? "Hold to generate fresh audio" : undefined}
        accessibilityState={{ busy: status === "loading" || status === "confirming" }}
        hitSlop={8}
        delayLongPress={LONG_PRESS_MS}
        onPress={() => {
          if (status === null) start(false);
          else if (status !== "confirming") toggleReadAloud();
        }}
        onLongPress={() => start(true)}
        className="h-7 w-7 items-center justify-center"
      >
        {status === "loading" || status === "confirming" ? (
          <AppActivityIndicator size="small" />
        ) : (
          <SymbolView
            name={status === "playing" ? "pause" : status === "paused" ? "play" : "speaker.wave.2"}
            size={13}
            tintColor={props.iconColor}
            type="monochrome"
          />
        )}
      </Pressable>
      {status !== null ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Stop reading"
          hitSlop={8}
          onPress={stopReadAloud}
          className="h-7 w-7 items-center justify-center"
        >
          <SymbolView name="stop.fill" size={12} tintColor={props.iconColor} type="monochrome" />
        </Pressable>
      ) : null}
    </>
  );
}
