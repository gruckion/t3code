import { useGT } from "gt-react";
import { useRef } from "react";

import type { VoiceCallbackPrompt } from "../../speech/voiceCallback";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";

export function VoiceCallbackDialog({ prompt }: { readonly prompt: VoiceCallbackPrompt | null }) {
  const gt = useGT();
  const popup = useRef<HTMLDivElement>(null);
  if (!prompt) return null;
  return (
    <AlertDialog
      key={prompt.id}
      open
      onOpenChange={(open) => {
        if (!open) prompt.decline();
      }}
    >
      {/* The window takes focus while the user may be typing, so no key press can answer at once. */}
      <AlertDialogPopup ref={popup} className="max-w-sm" initialFocus={popup}>
        <AlertDialogHeader>
          <AlertDialogTitle>{gt`Live voice`}</AlertDialogTitle>
          <AlertDialogDescription>{prompt.reason}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="outline" />}>{gt`Decline`}</AlertDialogClose>
          <Button onClick={prompt.answer}>{gt({ context: "verb, accepts a call" })`Answer`}</Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
