import { useAtomValue } from "@effect/atom-react";
import { READ_ALOUD_SPEEDS, type EnvironmentId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { PauseIcon, PlayIcon, SquareIcon, Volume2Icon } from "lucide-react";
import { useRef } from "react";

import { Button } from "~/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useEnvironmentSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { readAloudEnvironment } from "~/state/readAloud";
import {
  readAloudSessionKey,
  startReadAloud,
  stopReadAloud,
  toggleReadAloud,
  useReadAloudStore,
} from "./readAloudPlayer";

const LONG_PRESS_MS = 600;

/** Click plays or pauses; holding regenerates the audio instead of using the cached copy. */
export function ReadAloudButton({
  environmentId,
  threadKey,
  messageId,
  markdown,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadKey: string;
  readonly messageId: string;
  readonly markdown: string;
}) {
  const navigate = useNavigate();
  const allowed = useAtomValue(readAloudEnvironment.synthesize.permissionAtom(environmentId));
  const speed = useEnvironmentSettings(environmentId, (settings) => settings.readAloud.speed);
  const key = readAloudSessionKey(threadKey, messageId);
  const status = useReadAloudStore((state) =>
    state.session?.key === key ? state.session.status : null,
  );
  const pressTimer = useRef<number | null>(null);
  const longPressed = useRef(false);
  if (!allowed) return null;

  const start = (regenerate: boolean) =>
    startReadAloud({
      environmentId,
      threadKey,
      messageId,
      markdown,
      regenerate,
      playbackRate: READ_ALOUD_SPEEDS.find((option) => option.value === speed)?.playbackRate ?? 1,
      openSettings: () => void navigate({ to: "/settings/chat", hash: "read-aloud" }),
    });
  const cancelPress = () => {
    if (pressTimer.current !== null) window.clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };
  const label =
    status === "playing"
      ? "Pause reading"
      : status === "paused"
        ? "Resume reading"
        : status === "loading"
          ? "Preparing audio"
          : status === "confirming"
            ? "Confirm in the notice to read this long reply"
            : "Read aloud";
  const Icon = status === "playing" ? PauseIcon : status === "paused" ? PlayIcon : Volume2Icon;

  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              size="xs"
              variant="ghost-muted"
              aria-label={label}
              aria-busy={status === "loading"}
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                longPressed.current = false;
                cancelPress();
                pressTimer.current = window.setTimeout(() => {
                  pressTimer.current = null;
                  longPressed.current = true;
                  start(true);
                }, LONG_PRESS_MS);
              }}
              onPointerUp={cancelPress}
              onPointerLeave={cancelPress}
              onPointerCancel={cancelPress}
              // A touch hold opens the context menu; it must not compete with regenerate.
              onContextMenu={(event) => event.preventDefault()}
              onClick={() => {
                // The click that ends a long press already started regeneration.
                if (longPressed.current) {
                  longPressed.current = false;
                  return;
                }
                if (status === null) start(false);
                else if (status !== "confirming") toggleReadAloud();
              }}
            />
          }
        >
          <Icon
            className={cn(
              "size-3",
              (status === "loading" || status === "confirming") && "opacity-50",
            )}
          />
        </TooltipTrigger>
        <TooltipPopup>
          <p>{label}</p>
          {status === null ? (
            <p className="text-muted-foreground">Hold to generate fresh audio</p>
          ) : null}
        </TooltipPopup>
      </Tooltip>
      {status !== null ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                size="xs"
                variant="ghost-muted"
                aria-label="Stop reading"
                onClick={stopReadAloud}
              />
            }
          >
            <SquareIcon className="size-3" />
          </TooltipTrigger>
          <TooltipPopup>
            <p>Stop reading</p>
          </TooltipPopup>
        </Tooltip>
      ) : null}
    </>
  );
}
