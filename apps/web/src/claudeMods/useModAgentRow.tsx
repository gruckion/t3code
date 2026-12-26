/*
 * Ported from Claude Desktop 7.37095.0 (ion-dist.asar c95e4d2cf-BIj2DkPt.js `Xa`, `$a`, `to`,
 * cf74bc599 `ZG`, `QG`): the AgentRow site on each agent row of the session's background work.
 */
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModUiRenderAnswer } from "@t3tools/contracts/modUi";
import { type ReactNode, useEffect, useState } from "react";

import { ModSurface } from "./ModSurface";
import { useHookedFor, useInstanceInvalidation, useModUiThread } from "./ModUiThread";
import { agentRowIsDrawn, agentRowShape, SESSION_MODE_CSS } from "./surfaces";

/** A new row waits this long for its mod's answer before it shows as it is. */
const HOLD_MS = 300;
/** Desktop re-asks a live agent's row this often while the page is visible. */
const REFRESH_MS = 5_000;
const SETTLED = new Set(["completed", "failed", "killed"]);
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, "g");
const isPrintable = (char: string) => {
  const code = char.charCodeAt(0);
  return code >= 32 && code !== 127;
};

const labelOf = (answer: ModUiRenderAnswer): string | undefined => {
  const label = answer.props.label;
  if (typeof label !== "string") return undefined;
  // A mod's label may carry ANSI codes and controls; the row shows plain text.
  const plain = Array.from(label.replace(ANSI, "")).filter(isPrintable).join("").trim();
  return plain === "" ? undefined : plain.slice(0, 512);
};

export interface ModAgentRowFace {
  /** The mod hides this agent from the list, or its answer is still on its way. */
  readonly isHidden: boolean;
  /** What the row's title shows; `null` keeps the app's title. */
  readonly title: ReactNode | null;
}

/**
 * Asks the open thread's mods for one agent's row (`requestId` is the agent's id) and says how
 * the row shows: hidden, relabelled, or drawn with the engine slot as the row's words.
 */
export function useModAgentRow(
  agent: { readonly threadId: ThreadId; readonly agentId: string } | null,
  words: string,
): ModAgentRowFace {
  const served = useModUiThread();
  // Only the CLI that runs the agent knows its row.
  const thread = agent !== null && served?.threadId === agent.threadId ? served : null;
  const agentId = thread === null || agent === null ? null : agent.agentId;
  const view = thread === null ? null : thread.view;
  const componentSeq = useInstanceInvalidation(view, { component: "AgentRow" });
  const hooked = useHookedFor(thread, "AgentRow", componentSeq);
  const invalidation = useInstanceInvalidation(
    view,
    agentId === null ? null : { component: "AgentRow", instanceId: agentId },
  );
  const [answer, setAnswer] = useState<ModUiRenderAnswer | null>(null);
  const [isHeld, setHeld] = useState(hooked === true);
  const [refreshes, setRefreshes] = useState(0);
  const asking = thread !== null && agentId !== null && hooked !== false;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A timer that shows a new row once its mod has had 300 ms to answer.
  useEffect(() => {
    if (!isHeld) return;
    const timer = setTimeout(() => setHeld(false), HOLD_MS);
    return () => clearTimeout(timer);
  }, [isHeld]);

  const status = answer === null ? undefined : answer.props.status;
  const isLive = typeof status === "string" && !SETTLED.has(status);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A timer that re-asks a live agent's row every 5 s, as Desktop does.
  useEffect(() => {
    if (!asking || hooked !== true || !isLive) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") setRefreshes((count) => count + 1);
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [asking, hooked, isLive]);

  if (!asking) return { isHidden: false, title: null };
  const shown = answer !== null && answer.hooked ? answer : null;
  const isDrawn = shown !== null && agentRowIsDrawn(shown.tree);
  const label = shown === null ? undefined : labelOf(shown);
  const surface = (
    <ModSurface
      environmentId={thread.environmentId}
      threadId={thread.threadId}
      component="AgentRow"
      instanceId={agentId}
      propsOf={() => ({})}
      surfaceCss={SESSION_MODE_CSS}
      shapeTree={agentRowShape(label ?? words)}
      // Both only grow, so their sum changes whenever either does.
      invalidation={invalidation + refreshes}
      cwd={thread.cwd}
      onHooked={(isHooked) => thread.hooked.note("AgentRow", isHooked, componentSeq)}
      onAnswer={setAnswer}
      className={isDrawn ? "min-w-0" : "hidden"}
    />
  );
  return {
    isHidden: (isHeld && answer === null) || shown?.props.isHidden === true,
    title: (
      <>
        {surface}
        {isDrawn ? null : (label ?? words)}
      </>
    ),
  };
}
