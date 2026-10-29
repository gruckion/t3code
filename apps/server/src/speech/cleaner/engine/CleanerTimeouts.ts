import * as Context from "effect/Context";

/** Deadlines in milliseconds. Table narration took up to 10.6 s in testing, so a rule gets 12 s. */
export const CleanerTimeouts = Context.Reference<{
  readonly ruleMs: number;
  readonly classifierMs: number;
  readonly codeNarrationMs: number;
}>("t3/speech/cleaner/engine/CleanerTimeouts", {
  defaultValue: () => ({ ruleMs: 12_000, classifierMs: 1_500, codeNarrationMs: 3_500 }),
});
