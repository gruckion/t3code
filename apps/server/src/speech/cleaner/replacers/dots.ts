import * as Effect from "effect/Effect";
import type { RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { defineReplacer } from "../engine/Replacer.ts";

// `settings.json`, `github.com`, `read-aloud.test.ts`. A trailing sentence period is not part of it.
const DOTTED =
  /(?<![\p{L}\p{N}_.-])[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)+(?![\p{L}\p{N}_-]|\.[\p{L}\p{N}])/gu;
// `.env` and `.gitignore`, or `.t3` inside a path read with spaces for slashes.
const LEADING_DOT = /(^|[\s/~])\.(\p{L}[\p{L}\p{N}_-]*)/gu;
// Inline code that is only a name or a path; commands and expressions stay as code.
const INLINE_NAME = /^[\p{L}\p{N}_ ./~-]+$/u;
// In code, `x.length` is a property, so only these endings count as a file or site name there.
const NAME_ENDINGS = new Set(
  (
    "json jsonc md mdx ts tsx mts cts js jsx mjs cjs py rb go rs java kt swift c h cc cpp hpp cs " +
    "php html css scss sass less vue svelte dart lua sh zsh bash fish ps1 yml yaml toml ini cfg conf " +
    "xml plist txt log csv tsv sql db sqlite env lock pdf png jpg jpeg gif svg webp ico mp3 mp4 mov " +
    "wav zip gz tgz tar dmg app exe gguf wasm patch diff " +
    "com org net io dev ai co uk us gov edu me tv xyz"
  ).split(" "),
);

/**
 * A file or host name ends in a part that starts with a letter, such as `json` or `com`.
 * That leaves decimals (`1.5`), versions (`v1.2.3`) and initials (`e.g`, `U.S`) alone.
 */
const isName = (value: string) => {
  const parts = value.split(".");
  const last = parts.at(-1);
  return (
    last !== undefined &&
    /^\p{L}/u.test(last) &&
    parts.some((part) => part.length > 1) &&
    parts.every((part) => /\p{L}/u.test(part) || /^\d+$/.test(part)) &&
    !parts.slice(1).some((part) => /^\d+$/.test(part))
  );
};

const speakDots = (source: string, known = false) =>
  source.replace(DOTTED, (match) => {
    const ending = match.split(".").at(-1);
    if (
      !isName(match) ||
      (known && (ending === undefined || !NAME_ENDINGS.has(ending.toLowerCase())))
    )
      return match;
    return match.split(".").join(" dot ");
  });

/** Say the dot in file and host names; code blocks and link destinations stay as they are. */
const speakNames = (text: string): string => {
  let output = "";
  let cursor = 0;
  function visit(nodes: ReadonlyArray<RootContent>) {
    for (const node of nodes) {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      if (start === undefined || end === undefined) continue;
      const source = text.slice(start, end);
      let replacement: string | undefined;
      if (node.type === "text") replacement = speakDots(source);
      else if (node.type === "inlineCode" && INLINE_NAME.test(node.value))
        replacement = source.replace(
          node.value,
          speakDots(node.value, true).replace(LEADING_DOT, (_match, before: string, name: string) =>
            // A voice reads "dot env" as "dot end", so a short name is spelled: "dot E N V".
            `${before}dot ${/^\p{L}{1,3}$/u.test(name) ? name.toUpperCase().split("").join(" ") : name}`,
          ),
        );
      else if ("children" in node) visit(node.children);
      if (replacement !== undefined) {
        output += text.slice(cursor, start) + replacement;
        cursor = end;
      }
    }
  }
  visit(fromMarkdown(text).children);
  return output + text.slice(cursor);
};

export const dots = defineReplacer({
  id: "dots",
  description: "Read the dot in file names and site names as the word dot",
  matches: (text) => /[\p{L}\p{N}]\.\p{L}|(?:^|[\s`/~])\.\p{L}/u.test(text),
  replace: (text) => Effect.sync(() => speakNames(text)),
});
