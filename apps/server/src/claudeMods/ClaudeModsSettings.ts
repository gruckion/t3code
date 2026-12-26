import {
  ClaudeModConfig,
  ClaudeModsCommandError,
  type ClaudeModEntry,
  type ClaudeModsList,
} from "@t3tools/contracts/claudeMods";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { ClaudeSettings, type ServerSettings } from "@t3tools/contracts/settings";
import { spawnAndCollect } from "@t3tools/provider-core/server/snapshotProbe";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveSpawnCommand } from "@t3tools/shared/shell";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";

import { deriveProviderInstanceConfigMap } from "../provider/ProviderInstanceRegistryHydration.ts";
import {
  makeClaudeEnvironment,
  mergeClaudeProcessEnvironment,
  resolveClaudeHomePath,
} from "../provider/Drivers/ClaudeHome.ts";

// `claude plugin list --json` rows. Only the fields the mods page shows are read.
const PluginRow = Schema.Struct({
  id: Schema.String,
  version: Schema.optional(Schema.String),
  scope: Schema.optional(Schema.String),
  enabled: Schema.Boolean,
  installPath: Schema.optional(Schema.String),
  readFromFolder: Schema.optional(Schema.String),
  hasUserConfig: Schema.optional(Schema.Boolean),
  displayName: Schema.optional(Schema.String),
  summary: Schema.optional(Schema.String),
});
const decodePluginRows = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(PluginRow)));
const decodeConfig = Schema.decodeUnknownOption(Schema.fromJsonString(ClaudeModConfig));
const decodeHooks = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ modules: Schema.optional(Schema.Array(Schema.String)) })),
);
const decodeManifest = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ description: Schema.optional(Schema.String) })),
);
const decodeHomeSettings = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ disableAllHooks: Schema.optional(Schema.Boolean) })),
);
const decodeClaudeSettings = Schema.decodeUnknownOption(ClaudeSettings);
const encodeValues = Schema.encodeSync(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)),
);

const fail = (reason: string) => Effect.fail(new ClaudeModsCommandError({ reason }));

/** The Claude settings and process env of one Claude instance, as its sessions run with them. */
const claudeInstance = Effect.fn("claudeMods.instance")(function* (
  settings: ServerSettings,
  instanceId: ProviderInstanceId,
) {
  const instance = deriveProviderInstanceConfigMap(settings)[instanceId];
  if (instance === undefined || instance.driver !== "claudeAgent") {
    return yield* fail(`${instanceId} is not a Claude instance.`);
  }
  const decoded = decodeClaudeSettings(instance.config ?? {});
  if (Option.isNone(decoded)) return yield* fail(`${instanceId} has unreadable settings.`);
  const home = yield* HostProcess.HomeDirectory;
  const config = {
    ...decoded.value,
    binaryPath: expandHomePath(decoded.value.binaryPath, home),
  } satisfies ClaudeSettings;
  const processEnvironment = yield* mergeClaudeProcessEnvironment(
    { ...config, enabled: true },
    instance.environment,
    process.env,
  );
  const environment = yield* makeClaudeEnvironment(config, processEnvironment);
  return { config, environment };
});

/** Runs `claude plugin …` as the instance's sessions would see their plugins. */
const runPluginCommand = Effect.fn("claudeMods.runPluginCommand")(function* (
  instance: Effect.Success<ReturnType<typeof claudeInstance>>,
  args: ReadonlyArray<string>,
  stdin?: string,
) {
  const spawnCommand = yield* resolveSpawnCommand(instance.config.binaryPath, ["plugin", ...args], {
    env: instance.environment,
  });
  const result = yield* spawnAndCollect(
    instance.config.binaryPath,
    ChildProcess.make(spawnCommand.command, spawnCommand.args, {
      env: instance.environment,
      shell: spawnCommand.shell,
      ...(stdin === undefined ? {} : { stdin: { stream: Stream.encodeText(Stream.make(stdin)) } }),
    }),
  ).pipe(
    Effect.mapError((cause) => new ClaudeModsCommandError({ reason: cause.message })),
    // An install that waits on a question no one can answer here must not hang the page.
    Effect.timeoutOrElse({
      duration: "2 minutes",
      orElse: () => fail(`claude plugin ${args[0]} took longer than 2 minutes`),
    }),
  );
  if (result.code !== 0) {
    const output = `${result.stderr}\n${result.stdout}`.trim();
    return yield* fail(
      output.length > 0 ? output.slice(0, 2000) : `claude plugin ${args[0]} failed`,
    );
  }
  return result.stdout;
});

const readModFolder = Effect.fn("claudeMods.readModFolder")(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const read = (file: string) =>
    fileSystem.readFileString(path.join(folder, file)).pipe(Effect.option);
  const hooks = Option.flatMap(yield* read("hooks/hooks.json"), decodeHooks);
  const manifest = Option.flatMap(yield* read(".claude-plugin/plugin.json"), decodeManifest);
  return {
    // Having `modules` in hooks.json is what makes a plugin a mod.
    isMod: Option.exists(hooks, (value) => (value.modules?.length ?? 0) > 0),
    description: Option.getOrUndefined(Option.flatMapNullishOr(manifest, (m) => m.description)),
  };
});

/** Why no installed mod runs in the instance's sessions, if one switch turns them all off. */
const modsOffReason = Effect.fn("claudeMods.offReason")(function* (
  instance: Effect.Success<ReturnType<typeof claudeInstance>>,
) {
  // Safe mode keeps mods on from Claude Code 2.1.326, so only --bare turns them all off.
  if (instance.config.launchArgs.split(/\s+/).includes("--bare")) return "bare" as const;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const homePath = yield* resolveClaudeHomePath(instance.config, instance.environment);
  const userSettings = yield* fileSystem
    .readFileString(path.join(homePath, "settings.json"))
    .pipe(Effect.option);
  const hooksOff = Option.exists(
    Option.flatMap(userSettings, decodeHomeSettings),
    (value) => value.disableAllHooks === true,
  );
  return hooksOff ? ("disableAllHooks" as const) : undefined;
});

export const listClaudeMods = Effect.fn("claudeMods.list")(function* (
  settings: ServerSettings,
  instanceId: ProviderInstanceId,
) {
  const instance = yield* claudeInstance(settings, instanceId);
  const rows = decodePluginRows(yield* runPluginCommand(instance, ["list", "--json"]));
  if (Option.isNone(rows)) return yield* fail("Claude Code listed its plugins in an unknown form.");
  const mods: Array<ClaudeModEntry> = [];
  for (const row of rows.value) {
    const [name = row.id, source] = row.id.split("@");
    const isBuiltin = source === "builtin";
    const folder = row.readFromFolder ?? row.installPath;
    const contents = folder === undefined ? undefined : yield* readModFolder(folder);
    // Built-in mods ship inside the binary, so they have no folder to read.
    if (!isBuiltin && contents?.isMod !== true) continue;
    const config =
      row.hasUserConfig === true
        ? decodeConfig(yield* runPluginCommand(instance, ["configure", row.id, "--json"]))
        : Option.none();
    const description = row.summary ?? contents?.description;
    mods.push({
      id: row.id,
      name: row.displayName ?? name,
      ...(row.version === undefined || row.version === "unknown" ? {} : { version: row.version }),
      ...(description === undefined ? {} : { description }),
      ...(row.scope === undefined ? {} : { scope: row.scope }),
      enabled: row.enabled,
      isBuiltin,
      ...(Option.isSome(config) ? { config: config.value } : {}),
    });
  }
  const offReason = yield* modsOffReason(instance);
  return {
    mods: mods.toSorted(
      (a, b) => Number(a.isBuiltin) - Number(b.isBuiltin) || a.name.localeCompare(b.name),
    ),
    ...(offReason === undefined ? {} : { offReason }),
  } satisfies ClaudeModsList;
});

export const setClaudeModEnabled = Effect.fn("claudeMods.setEnabled")(function* (
  settings: ServerSettings,
  input: {
    readonly instanceId: ProviderInstanceId;
    readonly pluginId: string;
    readonly enabled: boolean;
  },
) {
  const instance = yield* claudeInstance(settings, input.instanceId);
  yield* runPluginCommand(instance, [input.enabled ? "enable" : "disable", input.pluginId]);
});

export const configureClaudeMod = Effect.fn("claudeMods.configure")(function* (
  settings: ServerSettings,
  input: {
    readonly instanceId: ProviderInstanceId;
    readonly pluginId: string;
    readonly values: Readonly<Record<string, string>>;
  },
) {
  const instance = yield* claudeInstance(settings, input.instanceId);
  // Claude Code keeps sensitive values in secure storage and the rest in settings `pluginConfigs`.
  yield* runPluginCommand(
    instance,
    ["configure", input.pluginId, "--values-stdin"],
    encodeValues(input.values),
  );
});

export const installClaudeMod = Effect.fn("claudeMods.install")(function* (
  settings: ServerSettings,
  input: { readonly instanceId: ProviderInstanceId; readonly plugin: string },
) {
  const instance = yield* claudeInstance(settings, input.instanceId);
  yield* runPluginCommand(instance, ["install", input.plugin]);
});

export const addClaudeModMarketplace = Effect.fn("claudeMods.addMarketplace")(function* (
  settings: ServerSettings,
  input: { readonly instanceId: ProviderInstanceId; readonly source: string },
) {
  const instance = yield* claudeInstance(settings, input.instanceId);
  yield* runPluginCommand(instance, ["marketplace", "add", input.source]);
});
