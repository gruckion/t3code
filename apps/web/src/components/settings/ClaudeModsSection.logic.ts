import type { ClaudeModConfig, ClaudeModOptionSchema } from "@t3tools/contracts/claudeMods";

export type ClaudeModOptionProblem =
  | { readonly kind: "required" }
  | { readonly kind: "number" }
  | { readonly kind: "min"; readonly min: number }
  | { readonly kind: "max"; readonly max: number };

/** A default as the form shows it: lists joined with commas, as Claude Code's own menu does. */
export function claudeModDefaultText(field: ClaudeModOptionSchema): string | undefined {
  const value = field.default;
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return undefined;
}

/** What is wrong with a typed value, by the field's `userConfig` rules, as Claude Code checks them. */
export function claudeModOptionProblem(
  field: ClaudeModOptionSchema,
  value: string,
): ClaudeModOptionProblem | null {
  const text = value.trim();
  // An empty field falls back to its default, which Claude Code accepts for a required one.
  if (text.length === 0) {
    return field.required === true && field.default === undefined ? { kind: "required" } : null;
  }
  if (field.type !== "number") return null;
  const number = Number(text);
  if (!Number.isFinite(number)) return { kind: "number" };
  if (field.min !== undefined && number < field.min) return { kind: "min", min: field.min };
  if (field.max !== undefined && number > field.max) return { kind: "max", max: field.max };
  return null;
}

/**
 * The values to send: only those the person changed, so a sensitive value they left blank keeps
 * the one in secure storage.
 */
export function changedClaudeModValues(
  config: ClaudeModConfig,
  drafts: Readonly<Record<string, string>>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(drafts).filter(([key, value]) => {
      const field = config.schema[key];
      if (field === undefined) return false;
      if (field.sensitive === true) return value.length > 0;
      const current = config.inputs[key];
      return current === undefined ? value.length > 0 : value !== current;
    }),
  );
}
