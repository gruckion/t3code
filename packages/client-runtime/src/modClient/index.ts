import type { ModUiClientModule } from "@t3tools/contracts/modUi";

import { CLIENT_BOOT_SCRIPT } from "./bootScript.ts";

export { CLIENT_BOOT_SCRIPT };

const BOOT_SCRIPT_HASH = "sha256-oBzrAXE6RbGcim/dQH3ia2W71ahLrKmaGQJSKMSJYxw=";
const cspOf = (scripts: string) =>
  `default-src 'none'; script-src ${scripts}; connect-src 'none'; img-src 'none'; style-src 'none'; font-src 'none'; media-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; webrtc 'block'`;

/** The module frame's document: no network, and only the pinned boot script may run. */
export function clientBootDocument(handshake: string, module: ModUiClientModule): string {
  const boot = {
    handshake,
    module: {
      modules: module.modules,
      runtime: module.runtime,
      limits: module.limits,
      files: module.files,
    },
  };
  const json = JSON.stringify(boot).replace(/</g, "\\u003c");
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="x-dns-prefetch-control" content="off"><meta http-equiv="Content-Security-Policy" content="${cspOf("'unsafe-inline' blob:")}"><meta http-equiv="Content-Security-Policy" content="${cspOf(`'${BOOT_SCRIPT_HASH}' 'strict-dynamic'`)}"></head><body><script type="application/json" id="boot">${json}</script><script>${CLIENT_BOOT_SCRIPT}</script></body></html>`;
}

/** The listens a `rendered` message carries: what the module wants to hear. */
export interface ClientListens {
  readonly pointer: boolean;
  readonly key: boolean;
  readonly focus: boolean;
  readonly motion: boolean;
  readonly beneath: boolean;
}

const read = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

export function clientListensOf(value: unknown): ClientListens {
  return {
    pointer: read(value, "pointer") === true,
    key: read(value, "key") === true,
    focus: read(value, "focus") === true,
    motion: read(value, "motion") === true,
    beneath: read(value, "beneath") === true,
  };
}

const CLIENT_TYPES = new Set(["Box", "Text", "Button", "Input", "Select", "Svg"]);

/** A module's tree names controls by `held` handles; the engine draws `press` owners. */
export function clientEngineTree(value: unknown, plugin: string): unknown {
  if (typeof value === "string") return value;
  if (typeof value !== "object" || value === null) return { type: "fragment" };
  const type = read(value, "type");
  if (typeof type !== "string" || !CLIENT_TYPES.has(type)) return { type: "fragment" };
  const children = read(value, "children");
  const held = read(value, "held");
  return {
    type,
    props: read(value, "props"),
    ...(Array.isArray(children)
      ? { children: children.map((child: unknown) => clientEngineTree(child, plugin)) }
      : {}),
    ...(typeof held === "number" ? { press: { plugin, handle: held } } : {}),
  };
}
