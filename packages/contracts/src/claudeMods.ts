import * as Schema from "effect/Schema";

/**
 * One hooks module of a Claude Code mod, compiled to plain ES module JavaScript: types
 * stripped, JSX turned into `h(...)` and `Fragment` calls, imports left as written.
 */
export const ClaudeModModule = Schema.Struct({
  /** The path hooks/hooks.json names, relative to that file. */
  path: Schema.String,
  code: Schema.String,
});
export type ClaudeModModule = typeof ClaudeModModule.Type;

/** A file of the mod that `$.audio.play({ asset })` can name, as a data URL. */
export const ClaudeModAsset = Schema.Struct({
  /** Relative to the plugin root, with forward slashes. */
  path: Schema.String,
  dataUrl: Schema.String,
});
export type ClaudeModAsset = typeof ClaudeModAsset.Type;

/**
 * A Claude Code plugin that ships function hooks (a mod), read from a `--plugin-dir` of a
 * Claude provider instance, so a client can run its interface hooks beside the session.
 */
export const ClaudeMod = Schema.Struct({
  name: Schema.String,
  root: Schema.String,
  /** The Claude provider instances that load it: their threads' sessions run its hooks. */
  instanceIds: Schema.Array(Schema.String),
  /** The `userConfig` defaults of plugin.json, as `register(on, options)` receives them. */
  options: Schema.Record(Schema.String, Schema.Unknown),
  modules: Schema.Array(ClaudeModModule),
  assets: Schema.Array(ClaudeModAsset),
  /** Why a module did not compile; the mod still loads its other modules. */
  errors: Schema.Array(Schema.String),
});
export type ClaudeMod = typeof ClaudeMod.Type;

export const ClaudeModList = Schema.Struct({
  mods: Schema.Array(ClaudeMod),
});
export type ClaudeModList = typeof ClaudeModList.Type;
