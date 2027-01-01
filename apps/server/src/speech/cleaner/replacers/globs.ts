import * as Effect from "effect/Effect";
import type { RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { defineReplacer } from "../engine/Replacer.ts";

// `**/fixtures/**`, `src/**/*.ts`, `*.md`: a path pattern with at least one `*`, and no spaces.
const GLOB = /^(?=[^*]*\*)[\p{L}\p{N}_.*/{},?-]+$/u;

/** `*golden*` as "with golden in its name", `golden*` as "starting with golden". */
const namePart = (stem: string) => {
  const word = stem.replaceAll("*", "");
  if (!word) return "";
  if (stem.startsWith("*") && stem.endsWith("*")) return ` with ${word} in its name`;
  if (stem.endsWith("*")) return ` starting with ${word}`;
  if (stem.startsWith("*")) return ` ending in ${word}`;
  return ` named ${word}`;
};

/** A glob as words, or `undefined` for a shape this does not know, which then stays as typed. */
const speakGlob = (glob: string): string | undefined => {
  const segments = glob.split("/").filter(Boolean);
  const last = segments.at(-1);
  if (last === undefined || /[{}?,]/.test(glob)) return undefined;
  const firstWild = segments.findIndex((segment) => segment.includes("*"));
  const base = firstWild === -1 ? [] : segments.slice(0, firstWild);
  const between = segments
    .slice(base.length, -1)
    .filter((segment) => segment !== "**" && !segment.includes("*"));
  if (segments.slice(base.length, -1).some((s) => s !== "**" && s.includes("*"))) return undefined;
  const where = [
    ...between.map((folder) => ` in a ${folder} folder`),
    ...(base.length ? [` in ${base.join(" ")}`] : []),
  ].join("");
  if (last === "**" || last === "*") {
    if (between.length === 0) return base.length ? `anything in ${base.join(" ")}` : "anything";
    const [folder, ...outer] = between;
    return `any ${folder} folder${outer.map((name) => ` in a ${name} folder`).join("")}${
      base.length ? ` in ${base.join(" ")}` : ""
    }`;
  }
  const dot = last.indexOf(".", last.lastIndexOf("*"));
  const extension = dot === -1 ? "" : last.slice(dot + 1);
  const stem = dot === -1 ? last : last.slice(0, dot);
  if (!stem.includes("*") || extension.includes("*")) return undefined;
  // The last extension in capitals, "JSONL" split so it is not heard as "JSON": "test dot TS file".
  const parts = extension.split(".");
  const ending = parts
    .at(-1)
    ?.toUpperCase()
    .replace(/^JSONL$/, "JSON L");
  const kind = extension ? `${[...parts.slice(0, -1), ending].join(" dot ")} file` : "file";
  return `any ${kind}${namePart(stem)}${where}`;
};

/** Read a glob in inline code, such as `**\/*.json`, as what it matches. */
export const globs = defineReplacer({
  id: "globs",
  description: "Read file patterns such as **/*.json as what they match",
  matches: (text) => text.includes("*") && text.includes("`"),
  replace: (text) =>
    Effect.sync(() => {
      let output = "";
      let cursor = 0;
      function visit(nodes: ReadonlyArray<RootContent>) {
        for (const node of nodes) {
          if (node.type === "inlineCode" && GLOB.test(node.value)) {
            const spoken = speakGlob(node.value);
            const start = node.position?.start.offset;
            const end = node.position?.end.offset;
            if (spoken === undefined || start === undefined || end === undefined) continue;
            output += text.slice(cursor, start) + spoken;
            cursor = end;
          } else if ("children" in node) visit(node.children);
        }
      }
      visit(fromMarkdown(text).children);
      return output + text.slice(cursor);
    }),
});
