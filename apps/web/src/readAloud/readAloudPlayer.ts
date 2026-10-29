import type { EnvironmentId, ReadAloudBlock, ReadAloudSynthesizeResult } from "@t3tools/contracts";
import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import { readAloudFailureReason } from "@t3tools/client-runtime/state/readAloud";
import {
  type AtomCommandResult,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type * as Cause from "effect/Cause";
import { create } from "zustand";

import { toastManager } from "~/components/ui/toast";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readAloudEnvironment } from "~/state/readAloud";
import { readPreparedConnection } from "~/state/session";

/** Blocks and per-block speech stay in state so follow-along highlighting can map words later. */
export interface ReadAloudSession {
  readonly key: string;
  readonly threadKey: string;
  readonly status: "loading" | "playing" | "paused";
  readonly blocks: ReadonlyArray<ReadAloudBlock>;
  readonly blockIndex: number;
  readonly speech: ReadonlyArray<ReadAloudSynthesizeResult | null>;
}

export const useReadAloudStore = create<{ readonly session: ReadAloudSession | null }>(() => ({
  session: null,
}));

export const readAloudSessionKey = (threadKey: string, messageId: string) =>
  `${threadKey}\u0000${messageId}`;

interface Run {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly markdown: string;
  readonly regenerate: boolean;
  readonly openSettings: () => void;
  readonly requests: Map<number, Promise<AtomCommandResult<ReadAloudSynthesizeResult, unknown>>>;
  blockCount: number;
  paused: boolean;
  /** The current block's audio is loaded, so resuming can play it at once. */
  loaded: boolean;
}

let current: Run | null = null;
let element: HTMLAudioElement | null = null;
let playbackRate = 1;

function audio(): HTMLAudioElement {
  element ??= new Audio();
  return element;
}

function updateSession(run: Run, patch: Partial<ReadAloudSession>) {
  if (current !== run) return;
  useReadAloudStore.setState(({ session }) =>
    session?.key === run.key ? { session: { ...session, ...patch } } : { session },
  );
}

export function startReadAloud(input: {
  readonly environmentId: EnvironmentId;
  readonly threadKey: string;
  readonly messageId: string;
  readonly markdown: string;
  readonly regenerate: boolean;
  readonly playbackRate: number;
  readonly openSettings: () => void;
}) {
  stopReadAloud();
  const run: Run = {
    key: readAloudSessionKey(input.threadKey, input.messageId),
    environmentId: input.environmentId,
    markdown: input.markdown,
    regenerate: input.regenerate,
    openSettings: input.openSettings,
    requests: new Map(),
    blockCount: 0,
    paused: false,
    loaded: false,
  };
  current = run;
  playbackRate = input.playbackRate;
  useReadAloudStore.setState({
    session: {
      key: run.key,
      threadKey: input.threadKey,
      status: "loading",
      blocks: [],
      blockIndex: 0,
      speech: [],
    },
  });
  void prepare(run);
}

async function prepare(run: Run) {
  const prepared = await runAtomCommand(
    appAtomRegistry,
    readAloudEnvironment.prepare,
    { environmentId: run.environmentId, input: { markdown: run.markdown } },
    { reportFailure: false },
  );
  if (current !== run) return;
  if (prepared._tag === "Failure") return fail(run, prepared);
  const { blocks } = prepared.value;
  if (blocks.length === 0) return stopReadAloud();
  run.blockCount = blocks.length;
  updateSession(run, { blocks, speech: blocks.map(() => null) });
  await playBlock(run, 0);
}

function request(run: Run, index: number) {
  if (index >= run.blockCount || run.requests.has(index)) return;
  run.requests.set(
    index,
    runAtomCommand(
      appAtomRegistry,
      readAloudEnvironment.synthesize,
      {
        environmentId: run.environmentId,
        input: {
          markdown: run.markdown,
          blockIndex: index,
          ...(run.regenerate ? { regenerate: true } : {}),
        },
      },
      { reportFailure: false },
    ),
  );
}

async function playBlock(run: Run, index: number) {
  if (index >= run.blockCount) return stopReadAloud();
  // The current block and the next: at most two synthesize calls are in flight.
  request(run, index);
  request(run, index + 1);
  run.loaded = false;
  updateSession(run, { blockIndex: index, ...(run.paused ? {} : { status: "loading" }) });
  const pending = run.requests.get(index);
  if (pending === undefined) return;
  const result = await pending;
  if (current !== run) return;
  if (result._tag === "Failure") return fail(run, result);
  const connection = readPreparedConnection(run.environmentId);
  const url =
    connection === null ? null : resolveAssetUrl(connection.httpBaseUrl, result.value.audioUrl);
  if (url === null) {
    stopReadAloud();
    toastManager.add({
      type: "error",
      title: "Could not play the reply",
      description: "Reconnect to this environment and try again.",
    });
    return;
  }
  useReadAloudStore.setState(({ session }) =>
    session?.key === run.key
      ? {
          session: {
            ...session,
            speech: session.speech.map((speech, position) =>
              position === index ? result.value : speech,
            ),
          },
        }
      : { session },
  );
  const player = audio();
  player.onended = () => {
    if (current === run) void playBlock(run, index + 1);
  };
  player.onerror = () => {
    if (current !== run) return;
    stopReadAloud();
    toastManager.add({ type: "error", title: "Could not play the reply audio" });
  };
  player.src = url;
  // A new source resets the rate to the default rate.
  player.defaultPlaybackRate = playbackRate;
  player.playbackRate = playbackRate;
  run.loaded = true;
  if (run.paused) return;
  resume(run);
}

function resume(run: Run) {
  updateSession(run, { status: "playing" });
  audio()
    .play()
    .catch(() => {
      if (current !== run) return;
      // Autoplay policy or a decode failure; keep the session so a click can retry.
      run.paused = true;
      updateSession(run, { status: "paused" });
    });
}

export function toggleReadAloud() {
  const run = current;
  if (run === null) return;
  if (run.paused) {
    run.paused = false;
    if (run.loaded) resume(run);
    else updateSession(run, { status: "loading" });
    return;
  }
  run.paused = true;
  audio().pause();
  updateSession(run, { status: "paused" });
}

export function stopReadAloud() {
  current = null;
  if (element !== null) {
    element.onended = null;
    element.onerror = null;
    element.pause();
    element.removeAttribute("src");
    element.load();
  }
  if (useReadAloudStore.getState().session !== null) useReadAloudStore.setState({ session: null });
}

export function stopReadAloudInThread(threadKey: string) {
  if (useReadAloudStore.getState().session?.threadKey === threadKey) stopReadAloud();
}

export function setReadAloudPlaybackRate(rate: number) {
  playbackRate = rate;
  if (element !== null && current !== null) {
    element.defaultPlaybackRate = rate;
    element.playbackRate = rate;
  }
}

function fail(run: Run, result: { readonly cause: Cause.Cause<unknown> }) {
  const error = squashAtomCommandFailure(result);
  stopReadAloud();
  const reason = readAloudFailureReason(error);
  const status =
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof error.status === "number"
      ? error.status
      : null;
  switch (reason) {
    case "not-configured":
      toastManager.add({
        type: "warning",
        title: "Read aloud is not set up",
        description: "Add an ElevenLabs key and a Jev key in Settings → Chat → Read aloud.",
        actionProps: { children: "Open settings", onClick: run.openSettings },
      });
      return;
    case "rate-limited":
      toastManager.add({
        type: "warning",
        title: "ElevenLabs is busy",
        description: "Too many requests at once. Try again in a moment.",
      });
      return;
    case "provider-failed":
      toastManager.add({
        type: "error",
        title: "ElevenLabs could not read this reply",
        description:
          status === 401 || status === 403
            ? "ElevenLabs rejected the API key. Check it in Settings → Chat → Read aloud."
            : status === null
              ? "ElevenLabs could not be reached."
              : `ElevenLabs answered with HTTP ${status}.`,
      });
      return;
    case "cleaner-failed":
      toastManager.add({
        type: "error",
        title: "Could not prepare the reply for speech",
        description: "Check the narration settings in Settings → Chat → Read aloud.",
      });
      return;
    case null:
      toastManager.add({
        type: "error",
        title: "Read aloud failed",
        description: error instanceof Error ? error.message : "Try again in a moment.",
      });
  }
}
