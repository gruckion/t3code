/// <reference types="node" />
// oxlint-disable effecttsgo/node-builtin-import -- The standalone voice host runs directly under Node without an Effect runtime.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { inspectVoiceSource, voiceSourceTool } from "./voiceSource.ts";

const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "voice-source-"));
const git = (...args: string[]) =>
  NodeChildProcess.execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args],
    {
      cwd: root,
      encoding: "utf8",
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: NodeOS.devNull, GIT_CONFIG_NOSYSTEM: "1" },
    },
  ).trim();

const blocked = [
  ".private/file.ts",
  "src/.env.ts",
  "env.local.js",
  "src/secrets.ts",
  "credentials.py",
  "vite.config.ts",
  "src/apiKeys.ts",
  "localConfig.ts",
  "serverSecrets.js",
  "dist/index.js",
  "src/_generated/schema.ts",
  "src/api.gen.ts",
  "vendor/lib.rs",
  "settings.json",
  "keys.pem",
  "bad\nname.ts",
  "nested/child.ts",
];

beforeAll(() => {
  git("init", "-q");
  for (const path of blocked) {
    NodeFS.mkdirSync(NodePath.dirname(NodePath.join(root, path)), { recursive: true });
    NodeFS.writeFileSync(NodePath.join(root, path), "excluded");
  }
  NodeFS.writeFileSync(
    NodePath.join(root, "src/main.ts"),
    "first\nconst value = '.*[a]';\n--help\nlast\n",
  );
  NodeFS.writeFileSync(NodePath.join(root, "other.py"), "# café\n# .*[a]\n");
  NodeFS.writeFileSync(NodePath.join(root, "data.ts"), "excluded\0binary");
  NodeFS.writeFileSync(NodePath.join(root, "auth.ts"), 'const apiKey = "excluded";');
  NodeFS.writeFileSync(NodePath.join(root, "bundle.js"), "// @generated\nexcluded");
  NodeFS.writeFileSync(NodePath.join(root, "many.ts"), "repeated\n".repeat(5000));
  NodeFS.writeFileSync(NodePath.join(root, "big.ts"), "excluded".repeat(140000));
  NodeFS.writeFileSync(
    NodePath.join(root, "ordinary.ts"),
    'const value = "Bearer syntheticcredential";',
  );
  NodeFS.symlinkSync("excluded", NodePath.join(root, "link.ts"));
  git("add", "-f", ".");
  git("commit", "-qm", "fixture", "--no-gpg-sign");
  git("rm", "-qr", "--cached", "nested");
  git("update-index", "--add", "--cacheinfo", "160000", git("rev-parse", "HEAD"), "nested");
  git("commit", "-qm", "gitlink", "--no-gpg-sign");
  NodeFS.writeFileSync(NodePath.join(root, "src/main.ts"), "excluded");
  NodeFS.writeFileSync(NodePath.join(root, "scratch.ts"), "excluded");
  git("add", "src/main.ts");
  git("replace", git("rev-parse", "HEAD:src/main.ts"), git("rev-parse", ":src/main.ts"));
});

afterAll(() => NodeFS.rmSync(root, { recursive: true, force: true }));

const search = (query: string) => inspectVoiceSource(root, { action: "search", query });
const read = (path: string) => inspectVoiceSource(root, { action: "read", path });

it("searches literal text in the pinned commit and reads inclusive numbered lines", async () => {
  expect(voiceSourceTool.name).toBe("inspect_source");
  const result = await search(".*[a]");
  expect(result).toContain(NodePath.basename(root));
  expect(result).toContain(git("rev-parse", "HEAD"));
  expect(result).toContain("src/main.ts:2: const value");
  expect(result).toContain("other.py:2: # .*[a]");
  expect(await search("--help")).toContain("src/main.ts:3: --help");
  const lines = await inspectVoiceSource(root, {
    action: "read",
    path: "src/main.ts",
    startLine: 2,
    endLine: 3,
  });
  expect(lines).toContain("src/main.ts:2: const value");
  expect(lines).toContain("src/main.ts:3: --help");
  expect(lines).not.toMatch(/first|last|excluded/);
});

it("excludes sensitive, generated, binary, linked, staged and untracked content in both modes", async () => {
  expect(await search("excluded")).toContain("No matches");
  expect(await search("syntheticcredential")).toContain("No matches");
  for (const path of [...blocked, "link.ts", "scratch.ts", "data.ts", "auth.ts", "bundle.js"]) {
    expect(await read(path)).not.toContain("excluded");
  }
});

it("rejects invalid arguments, revisions and path syntax", async () => {
  for (const path of [
    "../main.ts",
    "/main.ts",
    "HEAD:main.ts",
    "a\\b.ts",
    "--help.ts",
    ":(glob)*.ts",
  ]) {
    expect(await read(path)).toContain("Invalid");
  }
  for (const args of [
    null,
    {},
    { action: "search", query: "a\nb" },
    { action: "search", query: "" },
    { action: "read", path: "src/main.ts", ref: "HEAD~1" },
    { action: "read", path: "src/main.ts", startLine: 0 },
  ]) {
    expect(await inspectVoiceSource(root, args)).toContain("Invalid");
  }
});

it("labels limited results, misses and repository errors separately", async () => {
  const result = await search("repeated");
  expect(result).toContain("truncated");
  expect(result.length).toBeLessThan(10000);
  expect(await read("big.ts")).toContain("No eligible");
  expect(await inspectVoiceSource("", { action: "read", path: "src/main.ts" })).toContain(
    "Invalid",
  );
  expect(await read("missing.ts")).toContain("No eligible");
  expect(
    await inspectVoiceSource(NodePath.join(root, "src"), { action: "search", query: "first" }),
  ).toContain("Error");
});
