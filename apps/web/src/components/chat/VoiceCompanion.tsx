import {
  subscribeVoiceMessages,
  voiceMessages,
  type LiveVoiceSnapshot,
} from "@t3tools/client-runtime/live-voice";
import { useGT } from "gt-react";
import { AudioLinesIcon, BrainIcon } from "lucide-react";
import { useSyncExternalStore } from "react";

import { Button } from "../ui/button";

export function VoiceCompanion({
  threadKey,
  snapshot,
  onOpenAstra,
}: {
  threadKey: string;
  snapshot: LiveVoiceSnapshot;
  onOpenAstra: () => void;
}) {
  const gt = useGT();
  const model = "Astra";
  const messages = useSyncExternalStore(subscribeVoiceMessages, () => voiceMessages(threadKey));
  return (
    <aside
      aria-label={gt`Live voice`}
      className="mx-1 mb-2 rounded-2xl border border-border/60 bg-card px-4 py-3 text-sm text-foreground"
    >
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <AudioLinesIcon className="size-4" />
        {gt`Live voice`}
        <div className="ml-auto -mr-2 -my-1">
          <Button
            type="button"
            variant="ghost-muted"
            size="xs"
            onClick={onOpenAstra}
            aria-live="polite"
          >
            {snapshot.investigating && <BrainIcon aria-hidden />}
            {model}
            {snapshot.investigating && <> · {gt`thinking…`}</>}
          </Button>
        </div>
      </div>
      {messages.length > 0 && (
        <div className="mt-2 flex max-h-40 flex-col-reverse gap-2 overflow-y-auto overscroll-contain select-text">
          {messages
            .slice()
            .reverse()
            .map((message) => (
              <div
                key={message.id}
                className={
                  message.role === "user"
                    ? "max-w-[90%] shrink-0 self-end rounded-2xl bg-muted px-3 py-1.5 wrap-anywhere"
                    : "max-w-[95%] shrink-0 self-start py-1 wrap-anywhere"
                }
              >
                {message.text}
              </div>
            ))}
        </div>
      )}
    </aside>
  );
}
