import { ClaudeSettings, type ClaudeMod, type ServerSettings } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { transformSync } from "oxc-transform";

import { claudeLaunchArgPluginDirectories } from "./provider/Drivers/ClaudeSkills.ts";

const decodeClaudeSettings = Schema.decodeUnknownOption(ClaudeSettings);

const AUDIO_TYPES: Record<string, string> = {
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
};
// Folders whose audio no hook plays; the rest is sent once per client load.
const SKIPPED_FOLDERS = new Set(["node_modules", ".git", "tests", "media"]);
const ASSET_BUDGET_BYTES = 4 * 1024 * 1024;

const PluginManifest = Schema.Struct({
  name: Schema.String,
  userConfig: Schema.optional(
    Schema.Record(Schema.String, Schema.Struct({ default: Schema.optional(Schema.Unknown) })),
  ),
});
const HooksManifest = Schema.Struct({ modules: Schema.optional(Schema.Array(Schema.String)) });
const decodePluginManifest = Schema.decodeUnknownOption(Schema.fromJsonString(PluginManifest));
const decodeHooksManifest = Schema.decodeUnknownOption(Schema.fromJsonString(HooksManifest));

/** Every --plugin-dir of the enabled Claude instances, with the instances that load it. */
export function claudeModDirectories(
  settings: Pick<ServerSettings, "providerInstances">,
): ReadonlyMap<string, ReadonlyArray<string>> {
  const directories = new Map<string, Array<string>>();
  for (const [instanceId, instance] of Object.entries(settings.providerInstances)) {
    if (instance.driver !== "claudeAgent" || instance.enabled === false) continue;
    const config = decodeClaudeSettings(instance.config ?? {});
    if (Option.isNone(config)) continue;
    for (const directory of claudeLaunchArgPluginDirectories(config.value.launchArgs)) {
      directories.set(directory, [...(directories.get(directory) ?? []), instanceId]);
    }
  }
  return directories;
}

const readText = (fileSystem: FileSystem.FileSystem, path: string) =>
  fileSystem.readFileString(path).pipe(Effect.option);

const readAssets = Effect.fn("claudeMods.readAssets")(function* (root: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const entries = yield* fileSystem
    .readDirectory(root, { recursive: true })
    .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []));
  const assets: Array<ClaudeMod["assets"][number]> = [];
  let budget = ASSET_BUDGET_BYTES;
  for (const entry of entries.toSorted()) {
    const type = AUDIO_TYPES[path.extname(entry).toLowerCase()];
    const parts = entry.split(path.sep);
    if (type === undefined || parts.some((part) => SKIPPED_FOLDERS.has(part))) continue;
    const bytes = yield* fileSystem
      .readFile(path.join(root, entry))
      .pipe(Effect.orElseSucceed(() => new Uint8Array()));
    if (bytes.length === 0 || bytes.length > budget) continue;
    budget -= bytes.length;
    assets.push({
      path: parts.join("/"),
      dataUrl: `data:${type};base64,${Buffer.from(bytes).toString("base64")}`,
    });
  }
  return assets;
});

/** One plugin folder as a mod: none when it has no hooks modules. */
export const readClaudeMod = Effect.fn("claudeMods.readMod")(function* (
  root: string,
  instanceIds: ReadonlyArray<string>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const hooksDirectory = path.join(root, "hooks");
  const hooksText = yield* readText(fileSystem, path.join(hooksDirectory, "hooks.json"));
  if (Option.isNone(hooksText)) return undefined;
  const hooks = decodeHooksManifest(hooksText.value);
  const modulePaths = Option.isSome(hooks) ? (hooks.value.modules ?? []) : [];
  if (modulePaths.length === 0) return undefined;
  const manifestText = yield* readText(fileSystem, path.join(root, ".claude-plugin", "plugin.json"));
  const manifest = Option.flatMap(manifestText, decodePluginManifest);
  const name = Option.isSome(manifest) ? manifest.value.name : path.basename(root);
  const options: Record<string, unknown> = {};
  if (Option.isSome(manifest)) {
    for (const [key, entry] of Object.entries(manifest.value.userConfig ?? {})) {
      if (entry.default !== undefined) options[key] = entry.default;
    }
  }

  const modules: Array<ClaudeMod["modules"][number]> = [];
  const errors: Array<string> = [];
  for (const modulePath of modulePaths) {
    const file = path.resolve(hooksDirectory, modulePath);
    const source = yield* readText(fileSystem, file);
    if (Option.isNone(source)) {
      errors.push(`${modulePath}: not found`);
      continue;
    }
    // The engine's own compile: TypeScript stripped, JSX against the global h and Fragment.
    const compiled = transformSync(file, source.value, {
      jsx: { runtime: "classic", pragma: "h", pragmaFrag: "Fragment" },
    });
    if (compiled.errors.length > 0) {
      errors.push(`${modulePath}: ${compiled.errors.map((error) => error.message).join("; ")}`);
      continue;
    }
    modules.push({ path: modulePath, code: compiled.code });
  }
  return {
    name,
    root,
    instanceIds,
    options,
    modules,
    assets: yield* readAssets(root),
    errors,
  } satisfies ClaudeMod;
});

export const listClaudeMods = Effect.fn("claudeMods.list")(function* (
  settings: Pick<ServerSettings, "providerInstances">,
) {
  const mods: Array<ClaudeMod> = [];
  for (const [root, instanceIds] of claudeModDirectories(settings)) {
    const mod = yield* readClaudeMod(root, instanceIds);
    if (mod !== undefined) mods.push(mod);
  }
  return { mods };
});
