import * as Schema from "effect/Schema";

import { ProviderInstanceId } from "./providerInstance.ts";

/** One `userConfig` field, as `claude plugin configure --json` reports its schema. */
export const ClaudeModOptionSchema = Schema.Struct({
  type: Schema.String,
  title: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  required: Schema.optional(Schema.Boolean),
  default: Schema.optional(Schema.Unknown),
  options: Schema.optional(Schema.Array(Schema.String)),
  min: Schema.optional(Schema.Number),
  max: Schema.optional(Schema.Number),
  sensitive: Schema.optional(Schema.Boolean),
  multiple: Schema.optional(Schema.Boolean),
});
export type ClaudeModOptionSchema = typeof ClaudeModOptionSchema.Type;

/** A plugin's options and their current values: strings, as `--values-stdin` takes them. */
export const ClaudeModConfig = Schema.Struct({
  schema: Schema.Record(Schema.String, ClaudeModOptionSchema),
  inputs: Schema.Record(Schema.String, Schema.String),
  /** Options with a saved value; the rest use their default. */
  configured: Schema.Array(Schema.String),
});
export type ClaudeModConfig = typeof ClaudeModConfig.Type;

/** An installed plugin whose hooks module makes it a mod, as the instance's Claude Code lists it. */
export const ClaudeModEntry = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  version: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  scope: Schema.optional(Schema.String),
  enabled: Schema.Boolean,
  isBuiltin: Schema.Boolean,
  config: Schema.optional(ClaudeModConfig),
});
export type ClaudeModEntry = typeof ClaudeModEntry.Type;

export const ClaudeModsList = Schema.Struct({
  mods: Schema.Array(ClaudeModEntry),
  /** Why no installed mod runs in this instance's sessions, when something turns them all off. */
  offReason: Schema.optional(Schema.Literals(["disableAllHooks", "bare"])),
});
export type ClaudeModsList = typeof ClaudeModsList.Type;

export const ClaudeModsInstanceInput = Schema.Struct({ instanceId: ProviderInstanceId });

export const ClaudeModsSetEnabledInput = Schema.Struct({
  instanceId: ProviderInstanceId,
  pluginId: Schema.String,
  enabled: Schema.Boolean,
});

export const ClaudeModsConfigureInput = Schema.Struct({
  instanceId: ProviderInstanceId,
  pluginId: Schema.String,
  values: Schema.Record(Schema.String, Schema.String),
});

export const ClaudeModsInstallInput = Schema.Struct({
  instanceId: ProviderInstanceId,
  /** `name@marketplace`, or a name one marketplace holds. */
  plugin: Schema.String,
});

export const ClaudeModsAddMarketplaceInput = Schema.Struct({
  instanceId: ProviderInstanceId,
  /** A URL, a path, or a GitHub `owner/repo`. */
  source: Schema.String,
});

export class ClaudeModsCommandError extends Schema.TaggedError<ClaudeModsCommandError>()(
  "ClaudeModsCommandError",
  { reason: Schema.String, cause: Schema.optional(Schema.Defect()) },
) {
  override get message(): string {
    return this.reason;
  }
}
