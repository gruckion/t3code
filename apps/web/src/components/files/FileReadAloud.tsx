import { useEffect, useSyncExternalStore } from "react";
import { useGT } from "gt-react";
import { Volume2Icon } from "lucide-react";
import { readAloudButtonAction } from "@t3tools/client-runtime/read-aloud";
import { useClientSettings } from "~/hooks/useSettings";
import { readAloudController, warmReadAloud } from "~/speech/readAloud";
import { ReadAloudBar } from "~/components/chat/ReadAloudBar";
import { toastReadAloudError } from "~/components/chat/ReadAloudButton";
import { FileSurfaceAction } from "./fileSurfaceChrome";

/** The preview header's read-aloud button: reads the file's Markdown as a reply is read. */
export function ReadFileAloudAction({ id, text }: { readonly id: string; readonly text: string }) {
  const settings = useClientSettings((value) => value.readAloud);
  const state = useSyncExternalStore(
    readAloudController.subscribe,
    readAloudController.getSnapshot,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Loading the environment's local model while the preview is open hides its startup from the first click.
  useEffect(() => warmReadAloud(settings), [settings]);
  const gt = useGT();
  if (settings.provider === "off") return null;
  const action = readAloudButtonAction(state, id);
  const label =
    action === "stop" || action === "cancel"
      ? gt`Stop reading`
      : action === "resume"
        ? gt`Resume reading`
        : gt`Read aloud`;
  return (
    <FileSurfaceAction
      label={label}
      pressed={action !== "read"}
      onPress={() =>
        void readAloudController
          .toggle(id, text, settings)
          .then(() => toastReadAloudError(id, gt`Could not read aloud`))
      }
    >
      <Volume2Icon className="size-3.5" />
    </FileSurfaceAction>
  );
}

/** The player over the bottom of the preview while file `id` is read. */
export function FileReadAloudBar({ id }: { readonly id: string }) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reading stops with the preview, which holds its only player and highlight.
  useEffect(
    () => () => {
      if (readAloudController.getSnapshot().id === id) readAloudController.stop();
    },
    [id],
  );
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-4">
      <div className="pointer-events-auto w-full max-w-md">
        <ReadAloudBar fileId={id} />
      </div>
    </div>
  );
}
