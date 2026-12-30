import * as Layer from "effect/Layer";

import type { BlockClassifier } from "./ai/BlockClassifier.ts";
import type { CodeNarrator } from "./ai/CodeNarrator.ts";
import type { HashClassifier } from "./ai/HashClassifier.ts";
import type { ChatModel, NarrationDisabled, NarrationFailed } from "./ai/Narration.ts";
import type { NumberClassifier } from "./ai/NumberClassifier.ts";
import * as Provider from "./ai/Provider.ts";
import type { TableNarrator } from "./ai/TableNarrator.ts";
import { CleanerTimeouts } from "./engine/CleanerTimeouts.ts";
import type { Replacer } from "./engine/Replacer.ts";
import * as SpeechCleaner from "./engine/SpeechCleaner.ts";
import { arrows } from "./replacers/arrows.ts";
import { blockquotes } from "./replacers/blockquotes.ts";
import { codeBlocks } from "./replacers/codeBlocks.ts";
import { comparisons } from "./replacers/comparisons.ts";
import { dots } from "./replacers/dots.ts";
import { filePaths } from "./replacers/filePaths.ts";
import { globs } from "./replacers/globs.ts";
import { hashes, longHashes } from "./replacers/hashes.ts";
import { markdownTables } from "./replacers/markdownTables.ts";
import { migrationFiles } from "./replacers/migrationFiles.ts";
import { monthNames } from "./replacers/monthNames.ts";
import { numbers } from "./replacers/numbers.ts";
import { separators } from "./replacers/separators.ts";
import { urls } from "./replacers/urls.ts";

/**
 * Unwrap blocks first; clean inline references before tables, whose narrator drops backticks.
 * Comparisons follow quotes and tables, which can start with `>`. Numbers, month names and
 * dots come last, because links, paths and narration write the values they read.
 */
const replacers: ReadonlyArray<
  Replacer<
    NarrationFailed | NarrationDisabled,
    TableNarrator | CodeNarrator | BlockClassifier | HashClassifier | NumberClassifier
  >
> = [
  codeBlocks,
  urls,
  migrationFiles,
  hashes,
  globs,
  filePaths,
  separators,
  longHashes,
  markdownTables,
  blockquotes,
  arrows,
  comparisons,
  numbers,
  monthNames,
  dots,
];

/** Settings name rules by these ids, in the order they run. */
export const ruleIds = replacers.map((rule) => rule.id);

/** Needs an `HttpClient`; the server provides `FetchHttpClient.layer` once for all features. */
export const layer = (
  settings: Provider.ProviderSettings,
  timeouts: (typeof CleanerTimeouts)["Service"] = CleanerTimeouts.defaultValue(),
  /** Rule ids that leave their text unchanged. */
  disabledRules: ReadonlyArray<string> = [],
  chatModel?: Layer.Layer<ChatModel>,
) =>
  SpeechCleaner.layer(replacers.filter((rule) => !disabledRules.includes(rule.id))).pipe(
    Layer.provide(Provider.narratorLayer(settings, chatModel)),
    Layer.provide(Layer.succeed(CleanerTimeouts, timeouts)),
  );
