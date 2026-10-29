import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

import * as Dialog from "../../components/ui/Dialog";
import { appAtomRegistry } from "../../state/atom-registry";
import { readAloudEnvironment } from "../../state/readAloud";
import { environmentSession } from "../../state/session";
import { createReadAloudAudio } from "./readAloudAudio";
import {
  createReadAloudPlayer,
  readAloudSessionKey,
  type ReadAloudProblem,
  type ReadAloudStartInput,
} from "./readAloudPlayer";

const KEYS_HINT = "Add both keys in Settings → Chat → Read aloud in T3 Code on the web or desktop.";

function reportProblem(problem: ReadAloudProblem) {
  switch (problem.kind) {
    case "not-configured":
      return Dialog.alert(
        "Read aloud is not set up",
        `It needs an ElevenLabs key and a Jev key. ${KEYS_HINT}`,
      );
    case "rate-limited":
      return Dialog.alert(
        "ElevenLabs is busy",
        "Too many requests at once. Try again in a moment.",
      );
    case "provider-failed":
      return Dialog.alert(
        "ElevenLabs could not read this reply",
        problem.status === 401 || problem.status === 403
          ? `ElevenLabs rejected the API key. ${KEYS_HINT}`
          : problem.status === null
            ? "ElevenLabs could not be reached."
            : `ElevenLabs answered with HTTP ${problem.status}.`,
      );
    case "cleaner-failed":
      return Dialog.alert(
        "Could not prepare the reply for speech",
        "Check the narration settings in Settings → Chat → Read aloud on the web or desktop.",
      );
    case "unreachable":
      return Dialog.alert(
        "Could not play the reply",
        "Reconnect to this environment and try again.",
      );
    case "playback-failed":
      return Dialog.alert("Could not play the reply audio", "Try again in a moment.");
    case "unknown":
      return Dialog.alert("Read aloud failed", problem.message ?? "Try again in a moment.");
  }
}

function confirmCost(spokenChars: number) {
  return new Promise<boolean>((resolve) => {
    const count = new Intl.NumberFormat().format(spokenChars);
    Dialog.confirm({
      title: "Read this long reply?",
      message: `This reply is about ${count} characters (≈${count} ElevenLabs credits).`,
      confirmText: "Read anyway",
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false),
    });
  });
}

const player = createReadAloudPlayer({
  prepare: (environmentId, markdown, signal) =>
    runAtomCommand(
      appAtomRegistry,
      readAloudEnvironment.prepare,
      { environmentId, input: { markdown } },
      { reportFailure: false, signal },
    ),
  synthesize: (environmentId, input, signal) =>
    runAtomCommand(
      appAtomRegistry,
      readAloudEnvironment.synthesize,
      { environmentId, input },
      { reportFailure: false, signal },
    ),
  // The phone reaches the server over the LAN, a relay or a tunnel, never localhost, so the
  // audio resolves against the connection in use now, like other `/api/assets` files.
  resolveAudioUrl: (environmentId, audioUrl) => {
    const connection = appAtomRegistry.get(
      environmentSession.preparedConnectionValueAtom(environmentId),
    );
    return connection._tag === "Some"
      ? resolveAssetUrl(connection.value.httpBaseUrl, audioUrl)
      : null;
  },
  audio: createReadAloudAudio(),
  confirmCost,
  report: reportProblem,
});

let appStateSubscription: { readonly remove: () => void } | null = null;

export function startReadAloud(input: ReadAloudStartInput) {
  // Playback is foreground only; the session config does not keep audio alive in the background.
  appStateSubscription ??= AppState.addEventListener("change", (state) => {
    if (state === "background") player.stop();
  });
  player.start(input);
}

export const toggleReadAloud = player.toggle;
export const stopReadAloud = player.stop;
export const stopReadAloudInThread = player.stopInThread;
export const setReadAloudPlaybackRate = player.setPlaybackRate;

export function useReadAloudStatus(threadKey: string, messageId: string) {
  const key = readAloudSessionKey(threadKey, messageId);
  return useSyncExternalStore(player.subscribe, () => {
    const session = player.getSession();
    return session?.key === key ? session.status : null;
  });
}
