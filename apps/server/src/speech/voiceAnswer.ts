import { CommandId, RuntimeRequestId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts/orchestrationV2";
import { randomUuidV4 } from "@t3tools/provider-core/server/randomUuid";
import * as Effect from "effect/Effect";
import type { OrchestratorV2Shape } from "../orchestration-v2/Orchestrator.ts";
import type { ProjectionStoreV2Shape } from "../orchestration-v2/ProjectionStore.ts";
import { asksForSecret } from "./voiceQuestions.ts";

type Answer = string | ReadonlyArray<string>;
export type VoiceAnswerInput = {
  readonly requestId: string;
  /** A choice is its option label. */
  readonly answers: ReadonlyArray<{ readonly questionId: string; readonly answer: Answer }>;
};

/**
 * - `invalid`: still open, but the answers do not fit the questions.
 * - `changed`: answered, dismissed or not in this thread.
 * - `denied`: not an ordinary async question, or T3 refused. Nothing was sent.
 * - `unconfirmed`: the outcome is unknown.
 */
export type VoiceAnswerResult = "answered" | "invalid" | "changed" | "denied" | "unconfirmed";

const MAX_ANSWER_LENGTH = 8000;

/** The value the question card would submit, or undefined when the answer does not fit. */
function resolveAnswer(
  question: OrchestrationV2UserInputQuestion,
  answer: Answer,
): Answer | undefined {
  const option = (text: string) => {
    const spoken = text.trim().toLowerCase();
    const match =
      question.options.find(({ value }) => value === text) ??
      question.options.find(({ label }) => label.trim().toLowerCase() === spoken);
    return match && (match.value ?? match.label);
  };
  const entries = typeof answer === "string" ? [answer] : answer;
  const selected = [...new Set(entries.flatMap((entry) => option(entry) ?? []))];
  if (entries.every((entry) => option(entry) !== undefined)) {
    if (!question.multiSelect) return selected.length === 1 ? selected[0] : undefined;
    if (selected.length === 0) return question.required === true ? undefined : [];
    return selected.length >= (question.minSelections ?? 1) &&
      selected.length <= (question.maxSelections ?? Infinity)
      ? selected
      : undefined;
  }
  // Text cannot stand in for a required minimum of checked options.
  const needsSelection =
    question.multiSelect && question.required && question.minSelections !== undefined;
  const text = entries.length === 1 ? entries[0]?.trim() : undefined;
  return question.allowCustomAnswer === false || needsSelection || !text ? undefined : text;
}

function resolveAnswers(
  questions: ReadonlyArray<OrchestrationV2UserInputQuestion>,
  given: VoiceAnswerInput["answers"],
): Record<string, Answer> | undefined {
  const byId = new Map(given.map(({ questionId, answer }) => [questionId, answer]));
  if (!given.length || byId.size !== given.length) return;
  const resolved: Array<[string, Answer]> = [];
  for (const question of questions) {
    const answer = byId.get(question.id);
    if (answer === undefined) {
      if (question.required === false) continue;
      return;
    }
    const value = resolveAnswer(question, answer);
    if (value === undefined || value.length > MAX_ANSWER_LENGTH) return;
    resolved.push([question.id, value]);
  }
  return resolved.length === given.length ? Object.fromEntries(resolved) : undefined;
}

// The socket binds the thread. The model supplies only a request it was shown and the answers.
export function makeVoiceAnswerer(
  orchestrator: Pick<OrchestratorV2Shape, "dispatch">,
  projections: Pick<ProjectionStoreV2Shape, "getRuntimeResponseContext" | "getThreadShell">,
  threadId: ThreadId,
  creationSource: "web" | "mobile",
) {
  return async (input: VoiceAnswerInput): Promise<VoiceAnswerResult> => {
    if (!input.requestId.trim()) return "changed";
    const requestId = RuntimeRequestId.make(input.requestId.trim());
    const read = projections.getRuntimeResponseContext(threadId, requestId);
    return Effect.runPromise(
      Effect.gen(function* () {
        // Access can change during a call.
        const shell = yield* projections.getThreadShell(threadId);
        if (
          !shell ||
          shell.deletedAt ||
          shell.runtimeMode !== "full-access" ||
          shell.interactionMode === "plan"
        )
          return "denied" as const;
        const { request, item } = yield* read;
        if (!request) return "changed" as const;
        if (request.kind !== "user_input" || request.responseCapability.type !== "message")
          return "denied" as const;
        if (request.status !== "pending") return "changed" as const;
        // Recovery can turn a blocking prompt into a message request, so the item must be async too.
        if (
          item?.type !== "user_input_request" ||
          item.responseMode !== "message" ||
          asksForSecret(item.questions)
        )
          return "denied" as const;
        const answers = resolveAnswers(item.questions, input.answers);
        if (!answers) return "invalid" as const;
        const id = yield* randomUuidV4;
        return yield* orchestrator
          .dispatch({
            type: "runtime-request.respond",
            commandId: CommandId.make(`voice-answer:${id}`),
            threadId,
            requestId,
            answers,
            createdBy: "user",
            creationSource,
          })
          .pipe(
            Effect.as("answered" as const),
            // The answer and its message commit together, so a request still pending sent nothing.
            Effect.catch(() =>
              read.pipe(
                Effect.map(({ request }) =>
                  request?.status === "pending" ? ("denied" as const) : ("changed" as const),
                ),
              ),
            ),
          );
      }).pipe(Effect.orElseSucceed(() => "unconfirmed" as const)),
    );
  };
}

export const answerQuestionTool = {
  type: "function",
  name: "answer_question",
  description:
    "Only submit the user's explicit spoken answer to an ordinary question just asked aloud. Get requestId and questionId from current_thread.pendingQuestions. Use the user's words or exact option labels, never a guess or default. Never submit secrets or approvals. If unclear, ask. Do not send a separate message.",
  inputSchema: {
    type: "object",
    properties: {
      requestId: { type: "string" },
      answers: {
        type: "array",
        items: {
          type: "object",
          properties: {
            questionId: { type: "string" },
            answer: { anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }] },
          },
          required: ["questionId", "answer"],
          additionalProperties: false,
        },
      },
    },
    required: ["requestId", "answers"],
    additionalProperties: false,
  },
};

export function isVoiceAnswer(input: unknown): input is VoiceAnswerInput {
  return (
    !!input &&
    typeof input === "object" &&
    "requestId" in input &&
    typeof input.requestId === "string" &&
    "answers" in input &&
    Array.isArray(input.answers) &&
    input.answers.length > 0 &&
    input.answers.every(
      (row) =>
        row &&
        typeof row.questionId === "string" &&
        (typeof row.answer === "string" ||
          (Array.isArray(row.answer) && row.answer.every((v: unknown) => typeof v === "string"))),
    )
  );
}
export const answerReceipt: Record<VoiceAnswerResult, string> = {
  answered: "Answer accepted. Do not repeat it or send another message.",
  invalid: "No answer submitted. Ask for the missing answer or clarify the choice.",
  changed: "The question is no longer open. Do not resend.",
  denied: "No answer submitted. Use the question card.",
  unconfirmed: "Answer not confirmed. Check the card. Do not resend.",
};
