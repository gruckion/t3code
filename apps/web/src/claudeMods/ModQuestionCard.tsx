import { cliQuestion, rewrittenQuestionPrompt } from "@t3tools/client-runtime/state/mod-ui-tree";
import type { ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";
import type { ReactNode } from "react";

import { ModSite } from "./ModSite";

/**
 * The AskUserQuestion card as Desktop hosts it (c95e4d2cf `_o`, c2719cf1b `mb`): a mod may
 * rewrite the questions' words, or frame the card with a tree that holds the engine's node
 * once; the card keeps its own place after the frame.
 */
export function ModQuestionCard(props: {
  readonly prompt: ThreadPendingUserInput;
  readonly renderCard: (prompt: ThreadPendingUserInput) => ReactNode;
}) {
  const { prompt, renderCard } = props;
  // Desktop names the site by the tool_use id; a request without one has no site.
  if (prompt.nativeRequestId === undefined) return renderCard(prompt);
  return (
    <ModSite
      component="AskUserQuestion"
      instanceId={prompt.nativeRequestId}
      props={{ tool: "AskUserQuestion", questions: prompt.questions.map(cliQuestion) }}
      placement="keepsPlace"
      renderStock={(shown) => renderCard(rewrittenQuestionPrompt(prompt, shown["questions"]))}
    />
  );
}
