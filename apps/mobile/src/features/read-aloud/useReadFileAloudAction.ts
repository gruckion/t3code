import { readAloudButtonAction } from "@t3tools/client-runtime/read-aloud";
import { useGT } from "gt-react-native";
import { useEffect, useSyncExternalStore } from "react";
import type { AppBarAction } from "../../components/ui/AppBar.types";
import { alertReadAloudError } from "./ReadAloudButton";
import { readAloudController, warmReadAloud } from "./playback";
import { useReadAloudSettings } from "./useReadAloudSettings";

/**
 * The file screen's read-aloud button for the Markdown file `file` previews, read as a reply is
 * read; null when nothing is previewed or read aloud is off.
 */
export function useReadFileAloudAction(
  file: { readonly id: string; readonly text: string } | null,
): AppBarAction | null {
  const settings = useReadAloudSettings();
  const state = useSyncExternalStore(
    readAloudController.subscribe,
    readAloudController.getSnapshot,
  );
  const previewing = file !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Loading the environment's local model while a Markdown preview is open hides its startup from the first tap.
  useEffect(() => (previewing ? warmReadAloud(settings) : undefined), [previewing, settings]);
  const gt = useGT();
  if (!file || settings.provider === "off") return null;
  const action = readAloudButtonAction(state, file.id);
  return {
    accessibilityLabel:
      action === "cancel"
        ? gt`Cancel speech generation`
        : action === "stop"
          ? gt`Stop reading`
          : action === "resume"
            ? gt`Resume reading`
            : gt`Read aloud`,
    icon: "speaker.wave.2",
    selected: action !== "read",
    onPress: () =>
      void readAloudController
        .toggle(file.id, file.text, settings)
        .then(() => alertReadAloudError(file.id, gt`Could not read aloud`)),
  };
}
