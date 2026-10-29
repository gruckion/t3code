import {
  READ_ALOUD_CONFIRM_CHARS,
  READ_ALOUD_SPEEDS,
  type EnvironmentId,
  type ReadAloudBlock,
  type ReadAloudSynthesizeResult,
} from "@t3tools/contracts";
import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import {
  appendReadAloudChunk,
  readAloudFailureReason,
} from "@t3tools/client-runtime/state/readAloud";
import {
  type AtomCommandResult,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type * as Cause from "effect/Cause";

import { toastManager } from "~/components/ui/toast";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readAloudEnvironment } from "~/state/readAloud";
import { serverEnvironment } from "~/state/server";
import { readPreparedConnection } from "~/state/session";
import { attachReadAloudHighlights, followReadAloud } from "./readAloudHighlights";
import { readAloudSessionKey, useReadAloudStore, type ReadAloudSession } from "./readAloudStore";

interface Run {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly markdown: string;
  readonly regenerate: boolean;
  readonly openSettings: () => void;
  /** Aborted on stop, which interrupts in-flight prepare and synthesize calls. */
  readonly controller: AbortController;
  readonly requests: Map<string, Promise<AtomCommandResult<ReadAloudSynthesizeResult, unknown>>>;
  blocks: ReadonlyArray<ReadAloudBlock>;
  /** Bumped by a jump, so the chunk it replaced stops when its audio arrives. */
  generation: number;
  /** The chunk whose audio the element holds. */
  loadedAt: Position | null;
  paused: boolean;
  /** The current chunk's audio is loaded, so resuming can play it at once. */
  loaded: boolean;
  closeConfirmation: (() => void) | null;
}

interface Position {
  readonly block: number;
  readonly chunk: number;
}

let current: Run | null = null;
let element: HTMLAudioElement | null = null;
let playbackRate = 1;

function audio(): HTMLAudioElement {
  if (element !== null) return element;
  const created = new Audio();
  element = created;
  attachReadAloudHighlights({
    audio: created,
    loaded: () => (current === null ? null : current.loadedAt),
    seekToOffset: seekReadAloudToOffset,
  });
  return created;
}

function playbackRateFor(environmentId: EnvironmentId): number {
  const speed = appAtomRegistry.get(serverEnvironment.settingsValueAtom(environmentId))?.readAloud
    .speed;
  return READ_ALOUD_SPEEDS.find((option) => option.value === speed)?.playbackRate ?? 1;
}

/** The first block that ends after `offset`; past the last block, the last block. */
const blockAtOffset = (blocks: ReadonlyArray<ReadAloudBlock>, offset: number) => {
  const index = blocks.findIndex((block) => block.sourceEnd > offset);
  return index === -1 ? Math.max(0, blocks.length - 1) : index;
};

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
  readonly openSettings: () => void;
  /** A markdown offset to start at instead of the first block. */
  readonly startOffset?: number;
}) {
  stopReadAloud();
  const run: Run = {
    key: readAloudSessionKey(input.threadKey, input.messageId),
    environmentId: input.environmentId,
    markdown: input.markdown,
    regenerate: input.regenerate,
    openSettings: input.openSettings,
    controller: new AbortController(),
    requests: new Map(),
    blocks: [],
    generation: 0,
    loadedAt: null,
    paused: false,
    loaded: false,
    closeConfirmation: null,
  };
  current = run;
  playbackRate = playbackRateFor(input.environmentId);
  // Created first, so highlighting is attached before the session appears.
  audio();
  useReadAloudStore.setState({
    session: {
      key: run.key,
      threadKey: input.threadKey,
      messageId: input.messageId,
      markdown: input.markdown,
      status: "loading",
      blocks: [],
      blockIndex: 0,
      chunkIndex: 0,
      speech: [],
    },
  });
  followReadAloud();
  void prepare(run, input.startOffset);
}

/** Jumps the reply being read to the block holding a markdown offset. */
export function seekReadAloudToOffset(offset: number) {
  const run = current;
  if (run === null || run.blocks.length === 0) return;
  // A long reply waits for the cost confirmation before any audio plays.
  if (useReadAloudStore.getState().session?.status === "confirming") return;
  run.generation += 1;
  run.paused = false;
  run.loadedAt = null;
  const player = audio();
  player.onended = null;
  player.pause();
  followReadAloud();
  void playChunk(run, { block: blockAtOffset(run.blocks, offset), chunk: 0 });
}

async function prepare(run: Run, startOffset: number | undefined) {
  const prepared = await runAtomCommand(
    appAtomRegistry,
    readAloudEnvironment.prepare,
    { environmentId: run.environmentId, input: { markdown: run.markdown } },
    { reportFailure: false, signal: run.controller.signal },
  );
  if (current !== run) return;
  if (prepared._tag === "Failure") return fail(run, prepared);
  const { blocks, spokenChars, cached } = prepared.value;
  if (blocks.length === 0) return stopReadAloud();
  run.blocks = blocks;
  updateSession(run, { blocks, speech: blocks.map(() => null) });
  if (spokenChars > READ_ALOUD_CONFIRM_CHARS && (run.regenerate || !cached)) {
    updateSession(run, { status: "confirming" });
    if (!(await confirmCost(run, spokenChars))) {
      if (current === run) stopReadAloud();
      return;
    }
    if (current !== run) return;
  }
  await playChunk(run, {
    block: startOffset === undefined ? 0 : blockAtOffset(blocks, startOffset),
    chunk: 0,
  });
}

function confirmCost(run: Run, spokenChars: number) {
  return new Promise<boolean>((resolve) => {
    const count = new Intl.NumberFormat().format(spokenChars);
    let answered = false;
    const answer = (confirmed: boolean) => {
      if (answered) return;
      answered = true;
      run.closeConfirmation = null;
      resolve(confirmed);
    };
    const id = toastManager.add({
      type: "warning",
      title: "Read this long reply?",
      description: `This reply is about ${count} characters (≈${count} ElevenLabs credits).`,
      timeout: 0,
      actionProps: {
        children: "Read anyway",
        onClick: () => {
          answer(true);
          toastManager.close(id);
        },
      },
      onClose: () => answer(false),
    });
    run.closeConfirmation = () => {
      answer(false);
      toastManager.close(id);
    };
  });
}

const positionKey = ({ block, chunk }: Position) => `${block}:${chunk}`;

function request(run: Run, position: Position) {
  if (position.block >= run.blocks.length || run.requests.has(positionKey(position))) return;
  run.requests.set(
    positionKey(position),
    runAtomCommand(
      appAtomRegistry,
      readAloudEnvironment.synthesize,
      {
        environmentId: run.environmentId,
        input: {
          markdown: run.markdown,
          blockIndex: position.block,
          ...(position.chunk > 0 ? { chunkIndex: position.chunk } : {}),
          ...(run.regenerate ? { regenerate: true } : {}),
        },
      },
      { reportFailure: false, signal: run.controller.signal },
    ),
  );
}

async function playChunk(run: Run, position: Position) {
  if (position.block >= run.blocks.length) return stopReadAloud();
  const generation = run.generation;
  request(run, position);
  run.loaded = false;
  run.loadedAt = null;
  updateSession(run, {
    blockIndex: position.block,
    chunkIndex: position.chunk,
    ...(run.paused ? {} : { status: "loading" }),
  });
  const pending = run.requests.get(positionKey(position));
  if (pending === undefined) return;
  const result = await pending;
  if (current !== run || run.generation !== generation) return;
  if (result._tag === "Failure") return fail(run, result);
  const chunk = result.value;
  const next: Position =
    position.chunk + 1 < chunk.chunkCount
      ? { block: position.block, chunk: position.chunk + 1 }
      : { block: position.block + 1, chunk: 0 };
  // Generate the next chunk while this one plays: at most two calls are ever in flight.
  request(run, next);
  const connection = readPreparedConnection(run.environmentId);
  const url = connection === null ? null : resolveAssetUrl(connection.httpBaseUrl, chunk.audioUrl);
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
            speech: session.speech.map((timeline, index) =>
              index === position.block ? appendReadAloudChunk(timeline, chunk) : timeline,
            ),
          },
        }
      : { session },
  );
  const player = audio();
  player.onended = () => {
    if (current === run) void playChunk(run, next);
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
  run.loadedAt = position;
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
    followReadAloud();
    if (run.loaded) resume(run);
    else updateSession(run, { status: "loading" });
    return;
  }
  run.paused = true;
  audio().pause();
  updateSession(run, { status: "paused" });
}

function releaseSource(player: HTMLAudioElement) {
  player.removeAttribute("src");
  player.load();
}

export function stopReadAloud() {
  const run = current;
  current = null;
  run?.controller.abort();
  run?.closeConfirmation?.();
  if (element !== null) {
    const player = element;
    player.onended = null;
    player.onerror = null;
    if (player.paused) {
      releaseSource(player);
    } else {
      // load() drops queued media events, so release the source after `pause` is delivered.
      player.addEventListener(
        "pause",
        () => {
          if (current === null) releaseSource(player);
        },
        { once: true },
      );
      player.pause();
    }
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
