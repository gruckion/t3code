import {
  addVoiceTranscript,
  nextVoiceSpeed,
  voiceCopyText,
  type VoiceTranscript,
} from "@t3tools/client-runtime/voice-note";
import { useGT } from "gt-react";
import { createContext, useContext, useReducer, type ReactNode } from "react";
import { MessageCopyButton } from "../chat/MessageCopyButton";

export const VoiceGroupContext = createContext<{
  rate: number;
  next: () => void;
  report: (result: VoiceTranscript) => void;
  text: string;
} | null>(null);

export function VoiceGroup(props: { ids: readonly string[]; text: string; children: ReactNode }) {
  const [transcripts, report] = useReducer(addVoiceTranscript, new Map<string, string>());
  const [rate, next] = useReducer(nextVoiceSpeed, 1);
  return (
    <VoiceGroupContext
      value={{ rate, next, report, text: voiceCopyText(props.ids, transcripts, props.text) }}
    >
      {props.children}
    </VoiceGroupContext>
  );
}

export function VoiceSpeedButton() {
  const gt = useGT();
  const group = useContext(VoiceGroupContext);
  if (!group) return null;
  return (
    <button
      type="button"
      aria-label={gt`Playback speed.`}
      className="min-w-8 cursor-pointer rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground tabular-nums hover:bg-accent hover:text-foreground"
      onClick={group.next}
    >
      {group.rate}×
    </button>
  );
}

export function VoiceCopyButton(props: { children?: ReactNode }) {
  const group = useContext(VoiceGroupContext);
  return group?.text ? <MessageCopyButton text={group.text} variant="ghost" /> : props.children;
}
