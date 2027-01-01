import { useEffect, useSyncExternalStore } from "react";
import { useGT } from "gt-react";
import { Volume2Icon } from "lucide-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ReadAloudSettings } from "@t3tools/contracts/readAloud";
import { useClientSettings } from "../../hooks/useSettings";
import { readAloudButtonAction, type ReadAloudNext } from "@t3tools/client-runtime/read-aloud";
import { readAloudController, warmReadAloud } from "../../speech/readAloud";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { toastManager } from "../ui/toast";
import { HoldAction } from "./HoldAction";
import { threadLinkOrigins } from "./MarkdownThreadLink";

/**
 * Shows `title` and the error when reading message `id` failed. With null it is for whichever
 * message failed, as a reading that continues can fail on a later reply.
 */
export function toastReadAloudError(id: string | null, title: string) {
  const result = readAloudController.getSnapshot();
  if ((id === null || result.id === id) && result.status === "error")
    toastManager.add({ type: "error", title, description: result.error });
}

type ReadAloudButtonProps = {
  id: string;
  text: string;
  environmentId: EnvironmentId;
  /** The reply's host's `windowsDrivePaths` capability. */
  windowsDrivePaths: boolean | undefined;
  /** Finds the reply after the one read; with it, holding the button reads on from this reply. */
  next?: ReadAloudNext | undefined;
};

export function ReadAloudButton(props: ReadAloudButtonProps) {
  const settings = useClientSettings((value) => value.readAloud);
  if (settings.provider === "off") return null;
  return <EnabledReadAloudButton {...props} settings={settings} />;
}

function EnabledReadAloudButton({
  id,
  text,
  settings,
  environmentId,
  windowsDrivePaths,
  next,
}: ReadAloudButtonProps & { settings: ReadAloudSettings }) {
  const action = useSyncExternalStore(readAloudController.subscribe, () =>
    readAloudButtonAction(readAloudController.getSnapshot(), id),
  );
  const error = useSyncExternalStore(readAloudController.subscribe, () => {
    const state = readAloudController.getSnapshot();
    return state.id === id ? state.error : undefined;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Loading the environment's local model while replies are on screen hides its startup from the first click.
  useEffect(() => warmReadAloud(settings), [settings]);
  const gt = useGT();
  const reading = action !== "read";
  const label =
    action === "stop" || action === "cancel"
      ? gt`Stop reading`
      : action === "resume"
        ? gt`Resume reading`
        : gt`Read aloud`;
  const host = () => ({ windowsDrivePaths, appOrigins: threadLinkOrigins(environmentId) });
  const readFromHere = next
    ? async () => {
        await readAloudController.startFrom(id, text, settings, host(), next);
        toastReadAloudError(null, gt`Could not read aloud`);
      }
    : undefined;
  return (
    <Tooltip>
      <HoldAction onHold={readFromHere && (() => void readFromHere())}>
        <TooltipTrigger
          render={
            <Button
              type="button"
              size="xs"
              // The player above the composer shows what is being read; this only marks which reply.
              variant={reading ? "ghost" : "ghost-muted"}
              aria-label={label}
              aria-pressed={reading}
              aria-keyshortcuts={readFromHere ? "Shift+Enter" : undefined}
              onKeyDown={(event) => {
                if (!readFromHere || event.key !== "Enter" || !event.shiftKey) return;
                // Keeps the browser from also clicking the button.
                event.preventDefault();
                if (!event.repeat) void readFromHere();
              }}
              onClick={async () => {
                await readAloudController.toggle(id, text, settings, host());
                toastReadAloudError(id, gt`Could not read aloud`);
              }}
            >
              <Volume2Icon className="size-3" />
            </Button>
          }
        />
      </HoldAction>
      <TooltipPopup>
        {action === "cancel" ? gt`Cancel speech generation` : (error ?? label)}
        {readFromHere && action === "read" ? <div>{gt`Hold to read aloud from here`}</div> : null}
      </TooltipPopup>
    </Tooltip>
  );
}
