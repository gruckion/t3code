import type { ReadAloudSegment } from "@t3tools/contracts";
import { speechWords, spokenWords } from "@t3tools/shared/speechBlocks";
import { diffArrays } from "diff";

/** Cleaner rules that replace a block with a description, whose words do not follow the source. */
const SUMMARY_RULES = new Set(["code-blocks", "markdown-tables"]);

/** Word indexes, inclusive, into the source and spoken word lists. */
interface Unit {
  readonly kind: "verbatim" | "rewrite";
  readonly source: readonly [number, number];
  readonly spoken: readonly [number, number];
}

/**
 * Maps a block's spoken text back to its markdown with one word diff from start to end. Equal
 * words are verbatim; a changed run is a rewrite of its source span. A spoken word with no source
 * word of its own joins the word before it. A block a summary rule changed is one summary segment.
 */
export function buildSpeechSegments(input: {
  /** The block's markdown; offsets in the result add `sourceStart`. */
  readonly source: string;
  readonly sourceStart: number;
  readonly spokenText: string;
  /** Ids of the cleaner rules that changed the block. */
  readonly changes: ReadonlyArray<string>;
}): ReadonlyArray<ReadAloudSegment> {
  const source = speechWords(input.source);
  const spoken = spokenWords(input.spokenText);
  const summary: ReadAloudSegment = {
    kind: "summary",
    sourceStart: input.sourceStart,
    sourceEnd: input.sourceStart + input.source.length,
    spokenStart: 0,
    spokenEnd: input.spokenText.length,
  };
  if (spoken.length === 0) return [];
  if (source.length === 0) return [summary];

  const units: Unit[] = [];
  let changed = false;
  // Spoken words inserted before any unit exists join the first unit.
  let insertedFrom: number | null = null;
  const push = (unit: Unit) => {
    if (insertedFrom === null) {
      units.push(unit);
      return;
    }
    units.push({ kind: "rewrite", source: unit.source, spoken: [insertedFrom, unit.spoken[1]] });
    insertedFrom = null;
  };
  let group: { sourceFrom: number; sourceTo: number; spokenFrom: number; spokenTo: number } | null =
    null;
  const flush = () => {
    if (group === null) return;
    const { sourceFrom, sourceTo, spokenFrom, spokenTo } = group;
    group = null;
    changed = true;
    if (spokenTo === spokenFrom) return;
    if (sourceTo > sourceFrom) {
      push({
        kind: "rewrite",
        source: [sourceFrom, sourceTo - 1],
        spoken: [spokenFrom, spokenTo - 1],
      });
      return;
    }
    const previous = units.at(-1);
    if (previous === undefined) {
      insertedFrom ??= spokenFrom;
      return;
    }
    units[units.length - 1] = {
      kind: "rewrite",
      source: previous.source,
      spoken: [previous.spoken[0], spokenTo - 1],
    };
  };

  let sourceIndex = 0;
  let spokenIndex = 0;
  for (const part of diffArrays(
    source.map((word) => word.norm),
    spoken.map((word) => word.norm),
  )) {
    const count = part.value.length;
    if (part.added || part.removed) {
      group ??= {
        sourceFrom: sourceIndex,
        sourceTo: sourceIndex,
        spokenFrom: spokenIndex,
        spokenTo: spokenIndex,
      };
      if (part.removed) {
        sourceIndex += count;
        group.sourceTo = sourceIndex;
      } else {
        spokenIndex += count;
        group.spokenTo = spokenIndex;
      }
      continue;
    }
    flush();
    for (let offset = 0; offset < count; offset += 1) {
      push({
        kind: "verbatim",
        source: [sourceIndex + offset, sourceIndex + offset],
        spoken: [spokenIndex + offset, spokenIndex + offset],
      });
    }
    sourceIndex += count;
    spokenIndex += count;
  }
  flush();

  if (units.length === 0) return [summary];
  if (changed && input.changes.some((rule) => SUMMARY_RULES.has(rule))) return [summary];

  const merged: Unit[] = [];
  for (const unit of units) {
    const previous = merged.at(-1);
    if (
      previous?.kind === "verbatim" &&
      unit.kind === "verbatim" &&
      unit.source[0] === previous.source[1] + 1 &&
      unit.spoken[0] === previous.spoken[1] + 1
    ) {
      merged[merged.length - 1] = {
        kind: "verbatim",
        source: [previous.source[0], unit.source[1]],
        spoken: [previous.spoken[0], unit.spoken[1]],
      };
    } else {
      merged.push(unit);
    }
  }
  return merged.flatMap((unit) => {
    const sourceFirst = source[unit.source[0]];
    const sourceLast = source[unit.source[1]];
    const spokenFirst = spoken[unit.spoken[0]];
    const spokenLast = spoken[unit.spoken[1]];
    if (!sourceFirst || !sourceLast || !spokenFirst || !spokenLast) return [];
    return [
      {
        kind: unit.kind,
        sourceStart: input.sourceStart + sourceFirst.start,
        sourceEnd: input.sourceStart + sourceLast.end,
        spokenStart: spokenFirst.start,
        spokenEnd: spokenLast.end,
      },
    ];
  });
}
