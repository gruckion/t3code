import type { ScopedThreadRef } from "@t3tools/contracts";
import { useEffect, useState } from "react";

import { modUiEnvironment } from "~/state/modUi";
import { useEnvironmentQuery } from "~/state/query";

import { ModSurface } from "./ModSurface";
import { MOD_SURFACES } from "./surfaces";
import { useInstanceInvalidation } from "./useInstanceInvalidation";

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
  const chipInvalidation = useInstanceInvalidation(view, "session-mode");
  const [isChipShown, setChipShown] = useState(false);

  const log = view === null ? null : view.log;
  const logSeq = log === null ? 0 : log.seq;
  const [expiredLogSeq, setExpiredLogSeq] = useState(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A mod's log line shows for 10 s; this timer hides it.
  useEffect(() => {
    if (logSeq === 0) return undefined;
    const timer = window.setTimeout(() => setExpiredLogSeq(logSeq), LOG_LINE_MS);
    return () => window.clearTimeout(timer);
  }, [logSeq]);

  if (view === null || !view.serving) return null;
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
        {lines.length === 0 ? null : (
          <span
            data-engine-status-lines=""
            className="flex min-w-0 flex-1 items-center justify-end gap-3 mod-status-lines"
          >
            {lines.map((line) => (
              <span
                key={line.plugin}
                data-engine-status-line={line.plugin}
                className="flex min-w-0 items-baseline gap-2 overflow-hidden"
              >
                <span className="min-w-0 shrink-[0.001] truncate text-xs">{line.plugin}</span>
                <span className="min-w-0 shrink-[100] truncate">{line.text}</span>
              </span>
            ))}
          </span>
        )}
      </span>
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
        onDrawnChange={setChipShown}
        className={isChipShown ? "mod-session-chip" : "hidden"}
      />
    </>
  );
}
