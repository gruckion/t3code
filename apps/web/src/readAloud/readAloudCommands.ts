import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readAloudEnvironment } from "~/state/readAloud";
import { environmentThreadDetails } from "~/state/threads";
import { findMessageMarkdownRoot, sourceOffsetAtPoint } from "./readAloudDom";
import { seekReadAloudToOffset, startReadAloud } from "./readAloudPlayer";
import { readAloudSessionKey, useReadAloudStore } from "./readAloudStore";

const canReadAloud = (environmentId: EnvironmentId) =>
  appAtomRegistry.get(readAloudEnvironment.synthesize.permissionAtom(environmentId));

const NO_ENVIRONMENT_ATOM = Atom.make(false).pipe(Atom.withLabel("web-read-aloud:no-environment"));

export function useCanReadAloud(environmentId: EnvironmentId | null): boolean {
  return useAtomValue(
    environmentId === null
      ? NO_ENVIRONMENT_ATOM
      : readAloudEnvironment.synthesize.permissionAtom(environmentId),
  );
}

/** Reads the thread's last finished reply; false when there is none to read. */
export function readLastReply(input: {
  readonly threadRef: ScopedThreadRef;
  readonly threadKey: string;
  readonly openSettings: () => void;
}): boolean {
  const thread = appAtomRegistry.get(environmentThreadDetails.threadAtom(input.threadRef));
  if (thread === null || !canReadAloud(thread.environmentId)) return false;
  const message = thread.projection.messages.findLast(
    (candidate) =>
      candidate.role === "assistant" &&
      !candidate.streaming &&
      candidate.workflowScript !== true &&
      candidate.text.trim() !== "",
  );
  if (message === undefined) return false;
  startReadAloud({
    environmentId: thread.environmentId,
    threadKey: input.threadKey,
    messageId: message.id,
    markdown: message.text,
    regenerate: false,
    openSettings: input.openSettings,
  });
  return true;
}

/** Reads a reply from the word at a DOM point, such as the start of a selection. */
export function readAloudFromPoint(input: {
  readonly environmentId: EnvironmentId;
  readonly threadKey: string;
  readonly messageId: string;
  readonly markdown: string;
  readonly node: Node;
  readonly offset: number;
  readonly openSettings: () => void;
}): void {
  const root = findMessageMarkdownRoot(input.messageId);
  const found =
    root === null
      ? null
      : sourceOffsetAtPoint({
          root,
          markdown: input.markdown,
          node: input.node,
          offset: input.offset,
        });
  const startOffset = found === null ? 0 : found;
  const session = useReadAloudStore.getState().session;
  // A reply still being prepared starts again, from the new place.
  if (
    session?.key === readAloudSessionKey(input.threadKey, input.messageId) &&
    session.blocks.length > 0
  ) {
    seekReadAloudToOffset(startOffset);
    return;
  }
  startReadAloud({
    environmentId: input.environmentId,
    threadKey: input.threadKey,
    messageId: input.messageId,
    markdown: input.markdown,
    regenerate: false,
    openSettings: input.openSettings,
    startOffset,
  });
}
