import { useEffect, useSyncExternalStore } from "react";
import { useGT } from "gt-react-native";
import type { ReadAloudSettings } from "@t3tools/contracts/readAloud";
import { Pressable, type AccessibilityActionEvent } from "react-native";
import { SymbolView } from "../../components/ui/AppSymbol";
import * as Dialog from "../../components/ui/Dialog";
import {
  readAloudButtonAction,
  type ReadAloudHighlight,
  type ReadAloudNext,
} from "@t3tools/client-runtime/read-aloud";
import { isHeldPress } from "../../lib/heldPress";
import { readAloudController, warmReadAloud } from "./playback";
import { useReadAloudSettings } from "./useReadAloudSettings";

/**
 * The block and word being read in message `id` (the button's id), as markdown ranges of the
 * text that message renders plus text cues, or null while another message or none is read.
 */
export function useReadAloudHighlight(
  id: string,
  start?: number,
  length?: number,
): ReadAloudHighlight | null {
  return useSyncExternalStore(readAloudController.subscribeHighlight, () => {
    const highlight = readAloudController.getHighlight();
    if (highlight?.id !== id) return null;
    if (
      start !== undefined &&
      length !== undefined &&
      (highlight.word.start < start || highlight.word.start >= start + length)
    )
      return null;
    return highlight;
  });
}

/**
 * Shows `title` and the error when reading message `id` failed. With null it is for whichever
 * message failed, as a reading that continues can fail on a later reply.
 */
export function alertReadAloudError(id: string | null, title: string) {
  const result = readAloudController.getSnapshot();
  if ((id === null || result.id === id) && result.status === "error")
    Dialog.alert(title, result.error);
}

type ReadAloudButtonProps = {
  id: string;
  text: string;
  buttonSize: number;
  iconSize: number;
  /** The reply's host's `windowsDrivePaths` capability. */
  windowsDrivePaths: boolean | undefined;
  /** Finds the reply after the one read; with it, holding the button reads on from this reply. */
  next?: ReadAloudNext | undefined;
};

export function ReadAloudButton(props: ReadAloudButtonProps) {
  const settings = useReadAloudSettings();
  if (settings.provider === "off") return null;
  return <EnabledReadAloudButton {...props} settings={settings} />;
}

function EnabledReadAloudButton({
  id,
  text,
  buttonSize,
  iconSize,
  windowsDrivePaths,
  next,
  settings,
}: ReadAloudButtonProps & { settings: ReadAloudSettings }) {
  const action = useSyncExternalStore(readAloudController.subscribe, () =>
    readAloudButtonAction(readAloudController.getSnapshot(), id),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Loading the environment's local model while replies are on screen hides its startup from the first click.
  useEffect(() => warmReadAloud(settings), [settings]);
  const gt = useGT();
  const reading = action !== "read";
  const label =
    action === "cancel"
      ? gt`Cancel speech generation`
      : action === "stop"
        ? gt`Stop reading`
        : action === "resume"
          ? gt`Resume reading`
          : gt`Read aloud`;
  const readFromHere = next
    ? async () => {
        await readAloudController.startFrom(id, text, settings, { windowsDrivePaths }, next);
        alertReadAloudError(null, gt`Could not read aloud`);
      }
    : undefined;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: reading }}
      className="items-center justify-center"
      style={{ width: buttonSize, height: buttonSize }}
      {...(readFromHere
        ? {
            accessibilityActions: [{ name: "longpress", label: gt`Read aloud from here` }],
            onAccessibilityAction: (event: AccessibilityActionEvent) => {
              if (event.nativeEvent.actionName === "longpress") void readFromHere();
            },
            onLongPress: () => void readFromHere(),
          }
        : {})}
      onPress={async (event) => {
        if (readFromHere && isHeldPress(event)) return readFromHere();
        await readAloudController.toggle(id, text, settings, { windowsDrivePaths });
        alertReadAloudError(id, gt`Could not read aloud`);
      }}
    >
      {/* The same speaker as web; the player above the composer shows what is being read. */}
      <SymbolView
        name="speaker.wave.2"
        size={iconSize}
        tintColorClassName={reading ? "accent-foreground" : "accent-foreground-secondary"}
      />
    </Pressable>
  );
}
