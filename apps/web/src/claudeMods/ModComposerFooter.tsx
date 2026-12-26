import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useEffect, useRef, useState } from "react";

import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

import { modUiEnvironment } from "~/state/modUi";
import { useEnvironmentQuery } from "~/state/query";

import { ModStatusLines } from "./ModStatusLines";
import { ModSurface } from "./ModSurface";
import { MOD_SURFACES } from "./surfaces";
import { useHookedFor, useInstanceInvalidation, useModUiThread } from "./ModUiThread";

const LOG_LINE_MS = 10_000;

export interface ModComposerFooterProps {
  readonly threadRef: ScopedThreadRef;
  readonly cwd: string | undefined;
}

/**
 * A Claude thread's mod UI in the composer footer, beside the model picker, as Claude Desktop
 * lays it out (c95e4d2cf `EngineFooterStrip`, c2719cf1b status lines and SessionMode chip):
 * each mod's status line and its latest log line, then the mods' SessionMode chip.
 */
export function ModComposerFooter({ threadRef, cwd }: ModComposerFooterProps) {
  const { environmentId, threadId } = threadRef;
  const view = useEnvironmentQuery(
    modUiEnvironment.view({ environmentId, input: { threadId } }),
  ).data;
  const thread = useModUiThread();
  const chipSeq = useInstanceInvalidation(view, { component: "SessionMode" });
  // Desktop stops asking for the chip while no mod hooks SessionMode (c2719cf1b `sv`).
  const isChipHooked = useHookedFor(thread, "SessionMode", chipSeq);
  const chipInvalidation = useInstanceInvalidation(view, {
    component: "SessionMode",
    instanceId: "session-mode",
  });
  const [isChipShown, setChipShown] = useState(false);
  const chipHost = useRef<HTMLDivElement | null>(null);
  const [chipTip, setChipTip] = useState("");

  const log = view === null ? null : view.log;
  const logSeq = log === null ? 0 : log.seq;
  const isServing = view !== null && view.serving;
  const [expiredLogSeq, setExpiredLogSeq] = useState(0);
  // A line logged before the surface attached (a session.start hook) gets its 10 s once it shows.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A mod's log line shows for 10 s; this timer hides it.
  useEffect(() => {
    if (logSeq === 0 || !isServing) return undefined;
    const timer = window.setTimeout(() => setExpiredLogSeq(logSeq), LOG_LINE_MS);
    return () => window.clearTimeout(timer);
  }, [logSeq, isServing]);

  if (view === null || !isServing) return null;
  const lines = [
    ...view.statuses,
    ...(log === null || log.seq === expiredLogSeq ? [] : [{ plugin: log.plugin, text: log.text }]),
  ];
  const chip = MOD_SURFACES.SessionMode;
  return (
    <>
      <span
        data-engine-footer-strip=""
        className="flex min-w-0 flex-1 basis-0 items-center justify-end gap-3"
      >
        <ModStatusLines lines={lines} />
      </span>
      {isChipHooked === false ? null : (
        // A chip too wide for its place shows its whole text on hover (c2719cf1b `iv`).
        <Tooltip
          onOpenChange={(open) => {
            const host = chipHost.current;
            const text =
              host === null || host.shadowRoot === null
                ? ""
                : Array.from(host.shadowRoot.children, (child) =>
                    child.tagName === "STYLE" ? "" : (child.textContent ?? ""),
                  ).join("");
            setChipTip(
              open && host !== null && host.scrollWidth > host.clientWidth
                ? text.length > 300
                  ? `${text.slice(0, 299)}\u2026`
                  : text
                : "",
            );
          }}
        >
          {/* The chip gives up its width before the model picker, which cannot cut its own labels. */}
          <TooltipTrigger
            render={
              <span
                className={isChipShown ? "flex min-w-0 shrink-[999] overflow-hidden" : "hidden"}
              />
            }
          >
            <ModSurface
              environmentId={environmentId}
              threadId={threadId}
              component="SessionMode"
              instanceId="session-mode"
              propsOf={() => chip.propsOf()}
              surfaceCss={chip.surfaceCss}
              shapeTree={chip.shapeTree}
              invalidation={chipInvalidation}
              cwd={cwd}
              hostRef={(host) => {
                chipHost.current = host;
              }}
              onDrawnChange={setChipShown}
              onHooked={(isHooked) => thread?.hooked.note("SessionMode", isHooked, chipSeq)}
              className={isChipShown ? "mod-session-chip" : "hidden"}
            />
          </TooltipTrigger>
          {chipTip === "" ? null : <TooltipPopup side="top">{chipTip}</TooltipPopup>}
        </Tooltip>
      )}
    </>
  );
}
