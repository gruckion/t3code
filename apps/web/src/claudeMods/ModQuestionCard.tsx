import type { ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";
import type { ReactNode } from "react";

import { ModSite } from "./ModSite";

type Question = ThreadPendingUserInput["questions"][number];

/** A question as the AskUserQuestion tool's input names it: what Desktop sends a mod. */
const cliQuestion = (question: Question) => ({
  question: question.question,
  header: question.header,
  options: question.options.map((option) => ({
    label: option.label,
    description: option.description,
  })),
  multiSelect: question.multiSelect,
});

const textOf = (value: unknown, fallback: string) =>
  typeof value === "string" && value.trim() !== "" ? value : fallback;

/**
 * The card with the words a mod rewrote (Desktop's `lo`): question, header and option labels
 * change by position, while ids and option values stay, so the answer still reaches the tool.
 */
function rewrittenPrompt(
  prompt: ThreadPendingUserInput,
  questions: unknown,
): ThreadPendingUserInput {
  if (!Array.isArray(questions)) return prompt;
  return {
    ...prompt,
    questions: prompt.questions.map((question, index) => {
      const given: unknown = questions[index];
      if (typeof given !== "object" || given === null) return question;
      const options: unknown = Reflect.get(given, "options");
      return {
        ...question,
        question: textOf(Reflect.get(given, "question"), question.question),
        header: textOf(Reflect.get(given, "header"), question.header),
        options: question.options.map((option, optionIndex) => {
          const rewritten: unknown = Array.isArray(options) ? options[optionIndex] : undefined;
          if (typeof rewritten !== "object" || rewritten === null) return option;
          return {
            ...option,
            label: textOf(Reflect.get(rewritten, "label"), option.label),
            description: textOf(Reflect.get(rewritten, "description"), option.description),
            value: option.value ?? option.label,
          };
        }),
      };
    }),
  };
}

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
      renderStock={(shown) => renderCard(rewrittenPrompt(prompt, shown["questions"]))}
    />
  );
}
