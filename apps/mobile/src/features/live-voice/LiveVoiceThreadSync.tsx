import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThread } from "@t3tools/client-runtime/state/shell";
import type { LiveVoiceThread } from "@t3tools/client-runtime/live-voice";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useEffect } from "react";

import { environmentThreadDetails } from "../../state/threads";
import { syncLiveVoiceThread } from "./liveVoice";

export function liveVoiceThread(
  thread: EnvironmentThread | null,
  running: boolean,
): LiveVoiceThread {
  return {
    running,
    replies: (thread?.projection.messages ?? []).flatMap((message) =>
      message.role === "assistant"
        ? [{ id: message.id, markdown: message.text, streaming: message.streaming }]
        : [],
    ),
  };
}

/** Mounted only during a live session: the thread re-renders this on every streamed token. */
export function LiveVoiceThreadSync(props: {
  readonly threadKey: string;
  readonly threadRef: ScopedThreadRef;
  readonly running: boolean;
}) {
  const thread = liveVoiceThread(
    useAtomValue(environmentThreadDetails.threadAtom(props.threadRef)),
    props.running,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- feeds the module-level live session, which speaks replies as they stream
  useEffect(() => syncLiveVoiceThread(props.threadKey, thread));
  return null;
}
