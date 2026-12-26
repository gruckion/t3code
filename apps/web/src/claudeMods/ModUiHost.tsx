import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ModUiAsk, ModUiAskAnswer } from "@t3tools/contracts/modUi";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { toastManager } from "~/components/ui/toast";
import { useComposerDraftStore } from "~/composerDraftStore";
import { modUiEnvironment } from "~/state/modUi";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";

import { pressedRecently } from "./activation";
import { clearModPromptSuggestion, suggestModPrompt } from "./modPromptSuggestion";
import { ModSurface } from "./ModSurface";
import { MOD_SURFACES } from "./surfaces";
import { useInstanceInvalidation } from "./ModUiThread";

const DEFAULT_TOAST_MS = 4_000;

/** Desktop shows a mod toast for its asked time, capped at a minute, and never under 6 s. */
const toastTimeout = (timeoutMs: number | undefined) =>
  Math.max(
    timeoutMs === undefined || timeoutMs <= 0 ? DEFAULT_TOAST_MS : Math.min(timeoutMs, 60_000),
    6_000,
  );

function answerAsk(
  threadRef: ScopedThreadRef,
  ask: ModUiAsk,
  isWorking: boolean,
): Promise<ModUiAskAnswer> {
  const drafts = useComposerDraftStore.getState();
  const draft = drafts.getComposerDraft(threadRef);
  const prompt = draft === null ? "" : draft.prompt;
  switch (ask.kind) {
    case "ui_copy":
      // Desktop copies only right after the person pressed one of the mod's controls.
      if (!pressedRecently()) return Promise.resolve({ kind: "ui_copy", copied: false });
      return navigator.clipboard.writeText(ask.text).then(
        () => ({ kind: "ui_copy", copied: true }),
        () => ({ kind: "ui_copy", copied: false }),
      );
    case "ui_prompt_read":
      return Promise.resolve({ kind: "ui_prompt_read", text: prompt, cursor: prompt.length });
    case "ui_prompt_fill":
      drafts.setPrompt(threadRef, ask.mode === "replace" ? ask.text : prompt + ask.text);
      return Promise.resolve({ kind: "ui_prompt_fill", filled: true });
    case "ui_prompt_suggest": {
      // Desktop shows it only in an empty composer while no turn runs (c95e4d2cf `suggest`).
      const shown = prompt === "" && !isWorking && ask.text.trim() !== "";
      if (shown) suggestModPrompt(threadRef, ask.text);
      return Promise.resolve({ kind: "ui_prompt_suggest", shown });
    }
    case "ui_read_selection": {
      const text = window.getSelection()?.toString();
      return Promise.resolve(
        text === undefined || text === ""
          ? { kind: "ui_read_selection" }
          : { kind: "ui_read_selection", text },
      );
    }
  }
}

export interface ModUiHostProps {
  readonly threadRef: ScopedThreadRef;
  readonly isWorking: boolean;
  readonly cwd: string | undefined;
}

/**
 * A Claude thread's mod UI above the composer: the AbovePrompt band, the mods' toasts, and the
 * answers to what they ask of the page. `ModComposerFooter` draws the rest in the footer.
 */
export function ModUiHost({ threadRef, isWorking, cwd }: ModUiHostProps) {
  const { environmentId, threadId } = threadRef;
  const viewQuery = useEnvironmentQuery(
    modUiEnvironment.view({ environmentId, input: { threadId } }),
  );
  const view = viewQuery.data;
  const answer = useAtomCommand(modUiEnvironment.answer, { reportFailure: false });
  const shownToastSeq = useRef(0);
  const answeredAsks = useRef(new Set<string>());
  const [isBandDrawn, setBandDrawn] = useState(false);

  const bandInvalidation = useInstanceInvalidation(view, {
    component: "AbovePrompt",
    instanceId: "above-prompt",
  });

  const showToasts = useEffectEvent((upTo: number) => {
    if (view === null) return;
    for (const toast of view.toasts) {
      if (toast.seq <= shownToastSeq.current || toast.seq > upTo) continue;
      shownToastSeq.current = toast.seq;
      toastManager.add({
        type: "info",
        title: `${toast.plugin}: ${toast.text}`,
        timeout: toastTimeout(toast.timeoutMs),
      });
    }
  });
  const toastSeq = view === null ? 0 : (view.toasts.at(-1)?.seq ?? 0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Hands each new mod toast to the imperative toast manager once.
  useEffect(() => showToasts(toastSeq), [toastSeq]);

  const answerAsks = useEffectEvent((latestAskId: string | null) => {
    if (view === null || latestAskId === null) return;
    for (const { askId, ask } of view.asks) {
      if (answeredAsks.current.has(askId)) continue;
      answeredAsks.current.add(askId);
      void answerAsk(threadRef, ask, isWorking).then((reply) =>
        answer({ environmentId, input: { threadId, askId, answer: reply } }),
      );
    }
  });
  const lastAskId = view === null ? null : (view.asks.at(-1)?.askId ?? null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Answers the CLI's asks (clipboard, prompt, selection) from this page once each.
  useEffect(() => answerAsks(lastAskId), [lastAskId]);

  // A mod's suggested prompt lasts until the next turn starts.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Clears the module-level suggestion store when a turn starts.
  useEffect(() => {
    if (isWorking) clearModPromptSuggestion(threadRef);
  }, [isWorking, threadRef]);

  if (view === null || !view.serving) return null;
  const band = MOD_SURFACES.AbovePrompt;
  return (
    <ModSurface
      environmentId={environmentId}
      threadId={threadId}
      component="AbovePrompt"
      instanceId="above-prompt"
      propsOf={(metrics) => band.propsOf(metrics, { isWorking })}
      surfaceCss={band.surfaceCss}
      reservedInline={band.reservedInline}
      invalidation={bandInvalidation}
      cwd={cwd}
      onDrawnChange={setBandDrawn}
      className={isBandDrawn ? "mod-band" : "hidden"}
    />
  );
}
