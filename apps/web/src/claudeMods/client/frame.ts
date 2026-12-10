/*
 * Ported from Claude Desktop 7.37095.0 (ion-dist.asar c2719cf1b-BsXEVHH6.js: Gs, Ys, Ls).
 * A Client module runs in a hidden double frame: same-origin shell, then a no-network
 * `allow-scripts` srcdoc frame, joined by a MessageChannel after a random handshake.
 */
import type { ModUiClientModule } from "@t3tools/contracts";

import { CLIENT_BOOT_SCRIPT } from "./bootScript";

export type ClientFaultPhase = "load" | "render" | "run";

export interface ClientListens {
  readonly pointer: boolean;
  readonly key: boolean;
  readonly focus: boolean;
  readonly motion: boolean;
  readonly beneath: boolean;
}

/** What one mounted instance hears from the frame. */
export interface ClientInstanceEvents {
  readonly isAwaitingRender: () => boolean;
  readonly onRendered: (text: string, listens: ClientListens) => void;
  readonly onFault: (reason: string, phase: ClientFaultPhase) => void;
  readonly onSchedule: () => void;
  readonly onPost: (text: string) => void;
  readonly onStartTimer: (timer: number, ms: number) => void;
  readonly onStopTimer: (timer: number) => void;
}

export type ClientFrameMessage = { readonly type: string } & Record<string, unknown>;

export interface ClientAttachment {
  readonly id: number;
  readonly send: (message: ClientFrameMessage) => void;
  readonly detach: () => void;
}

export interface ClientFrame {
  readonly loaded: Promise<void>;
  readonly attach: (
    events: ClientInstanceEvents,
    mount: Record<string, unknown>,
  ) => ClientAttachment;
  readonly isGone: () => boolean;
  readonly dispose: (reason: string) => void;
}

const LOAD_LIMIT_MS = 10_000;
const BOOT_SCRIPT_HASH = "sha256-oBzrAXE6RbGcim/dQH3ia2W71ahLrKmaGQJSKMSJYxw=";
const cspOf = (scripts: string) =>
  `default-src 'none'; script-src ${scripts}; connect-src 'none'; img-src 'none'; style-src 'none'; font-src 'none'; media-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; webrtc 'block'`;
const HIDDEN = "position:absolute;width:0;height:0;border:0;visibility:hidden;pointer-events:none";

function bootDocument(boot: unknown): string {
  const json = JSON.stringify(boot).replace(/</g, "\\u003c");
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="x-dns-prefetch-control" content="off"><meta http-equiv="Content-Security-Policy" content="${cspOf("'unsafe-inline' blob:")}"><meta http-equiv="Content-Security-Policy" content="${cspOf(`'${BOOT_SCRIPT_HASH}' 'strict-dynamic'`)}"></head><body><script type="application/json" id="boot">${json}</script><script>${CLIENT_BOOT_SCRIPT}</script></body></html>`;
}

function randomHandshake(win: Window): string {
  const bytes = new Uint8Array(16);
  win.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const read = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

export const faultReason = (value: unknown) =>
  typeof value === "string" && value !== "" ? value.slice(0, 200) : "the module threw";

export function phaseOf(during: unknown): ClientFaultPhase {
  return during === "mount" ? "load" : during === "render" ? "render" : "run";
}

function listensOf(value: unknown): ClientListens {
  return {
    pointer: read(value, "pointer") === true,
    key: read(value, "key") === true,
    focus: read(value, "focus") === true,
    motion: read(value, "motion") === true,
    beneath: read(value, "beneath") === true,
  };
}

/** More than 400 messages in a second tears the frame down. */
function floodGuard(onFlood: () => void) {
  const times: Array<number> = [];
  return () => {
    const now = Date.now();
    while (times.length > 0 && now - (times[0] ?? now) >= 1000) times.shift();
    times.push(now);
    if (times.length <= 400) return true;
    times.length = 0;
    onFlood();
    return false;
  };
}

function loadTimeoutReason(stage: "silent" | "started" | "joined" | "loaded") {
  switch (stage) {
    case "silent":
      return `its shell did not start: its document did not load from the page's own origin (unreachable, or refused by the page's content security policy); waited ${LOAD_LIMIT_MS}ms`;
    case "started":
      return `its module frame did not answer: its shell ran, the runtime inside never did; waited ${LOAD_LIMIT_MS}ms`;
    default:
      return `did not load: the module's top level never settled (an import or a top-level await still pending); waited ${LOAD_LIMIT_MS}ms`;
  }
}

function openClientFrame(win: Window, module: ModUiClientModule, onGone: () => void): ClientFrame {
  const doc = win.document;
  const handshake = randomHandshake(win);
  const instances = new Map<number, ClientInstanceEvents>();
  let lastId = 0;
  let port: MessagePort | null = null;
  let queued: Array<ClientFrameMessage & { readonly id: number }> = [];
  let isGone = false;
  let refusals = 0;
  let loads = 0;
  let stage: "silent" | "started" | "joined" | "loaded" = "silent";
  let settle: ((error?: Error) => void) | null = null;
  const loaded = new Promise<void>((resolve, reject) => {
    settle = (error) => (error === undefined ? resolve() : reject(error));
  });
  loaded.catch(() => undefined);
  const warn = (text: string) =>
    console.warn(`engine surface: Client frame ${text}`, { plugin: module.plugin });

  const holder = doc.createElement("div");
  holder.setAttribute("data-client-frame-host", module.plugin);
  holder.setAttribute("style", HIDDEN);
  const frame = doc.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.setAttribute("allow", "");
  frame.setAttribute("aria-hidden", "true");
  frame.setAttribute("tabindex", "-1");
  frame.setAttribute("data-client-frame", module.plugin);
  frame.setAttribute("style", HIDDEN);
  frame.setAttribute("name", handshake);
  frame.setAttribute("src", new URL("/client-shell-v1.html", doc.baseURI).href);
  const boot = {
    type: "boot",
    handshake,
    document: bootDocument({
      handshake,
      module: {
        modules: module.modules,
        runtime: module.runtime,
        limits: module.limits,
        files: module.files,
      },
    }),
  };
  const isFlowing = floodGuard(() => tearDown("flooded the page with messages"));
  const loadTimer = win.setTimeout(() => tearDown(loadTimeoutReason(stage)), LOAD_LIMIT_MS);

  function post(message: ClientFrameMessage & { readonly id: number }) {
    if (port === null) queued.push(message);
    else port.postMessage(message);
  }
  function tearDown(
    reason: string,
    phase: ClientFaultPhase = stage === "loaded" ? "run" : "load",
    quiet = false,
  ) {
    if (isGone) return;
    isGone = true;
    queued = [];
    if (!quiet) warn(`torn down: ${reason}`);
    win.clearTimeout(loadTimer);
    win.removeEventListener("message", onWindowMessage);
    settle?.(new Error(reason));
    if (port !== null) {
      port.onmessage = null;
      port.close();
      port = null;
    }
    holder.remove();
    frame.remove();
    const left = [...instances.values()];
    instances.clear();
    for (const instance of left) instance.onFault(reason, phase);
    onGone();
  }
  function refuse(what: string) {
    refusals += 1;
    warn(`sent what the page refuses (${what})`);
    if (refusals >= 3) tearDown("kept sending what the page refuses");
  }
  function onPortMessage(event: MessageEvent) {
    if (isGone || !isFlowing()) return;
    const data: unknown = event.data;
    const type = read(data, "type");
    const kind = typeof type === "string" ? type : "";
    if (kind === "loaded") {
      stage = "loaded";
      win.clearTimeout(loadTimer);
      settle?.();
      settle = null;
      return;
    }
    if (kind === "failed") {
      tearDown(`did not load: ${faultReason(read(data, "message"))}`);
      return;
    }
    const id = read(data, "id");
    const instance = typeof id === "number" ? instances.get(id) : undefined;
    if (instance === undefined) {
      if (!(typeof id === "number" && id > 0 && id <= lastId)) {
        refuse(`no instance ${String(id).slice(0, 20)}`);
      }
      return;
    }
    const text = read(data, "text");
    const timer = read(data, "timer");
    switch (kind) {
      case "rendered":
        if (typeof text !== "string") break;
        if (!instance.isAwaitingRender()) return refuse("a render nobody asked for");
        return instance.onRendered(text, listensOf(read(data, "listens")));
      case "fault":
        return instance.onFault(faultReason(read(data, "message")), phaseOf(read(data, "during")));
      case "schedule":
        return instance.onSchedule();
      case "post":
        if (typeof text === "string") return instance.onPost(text);
        break;
      case "startTimer": {
        const ms = read(data, "ms");
        if (typeof timer === "number" && typeof ms === "number") {
          return instance.onStartTimer(timer, ms);
        }
        break;
      }
      case "stopTimer":
        if (typeof timer === "number") return instance.onStopTimer(timer);
        break;
    }
    refuse(`"${kind.slice(0, 20)}" off the protocol`);
  }
  function onFrameLoad() {
    loads += 1;
    if (loads > 1) tearDown("navigated away from the document it was given");
  }
  function onWindowMessage(event: MessageEvent) {
    if (frame.contentWindow === null || event.source !== frame.contentWindow) return;
    const data: unknown = event.data;
    const type = read(data, "type");
    const isOurs = read(data, "handshake") === handshake;
    if (type === "gone" && isOurs) {
      tearDown("navigated away from the document it was given");
      return;
    }
    if (type === "started" && isOurs) {
      if (stage === "silent") {
        stage = "started";
        frame.contentWindow.postMessage(boot, "*");
      }
      return;
    }
    if (type !== "ready") return;
    const [joined] = event.ports;
    if (!isOurs || port !== null || joined === undefined || event.ports.length !== 1) {
      refuse("a ready with the wrong handshake or ports, or a second one");
      return;
    }
    stage = "joined";
    port = joined;
    port.onmessage = onPortMessage;
    const waiting = queued;
    queued = [];
    for (const message of waiting) port.postMessage(message);
  }

  win.addEventListener("message", onWindowMessage);
  frame.addEventListener("load", onFrameLoad);
  holder.attachShadow({ mode: "open" }).appendChild(frame);
  doc.body.appendChild(holder);
  if (frame.contentWindow === null) holder.replaceWith(frame);

  return {
    loaded,
    attach(events, mount) {
      const id = ++lastId;
      instances.set(id, events);
      const send = (message: ClientFrameMessage) => {
        if (!isGone && instances.has(id)) post({ ...message, id });
      };
      send({ type: "mount", ...mount });
      return {
        id,
        send,
        detach() {
          if (instances.delete(id) && !isGone) post({ type: "unmount", id });
        },
      };
    },
    isGone: () => isGone,
    dispose: (reason) => tearDown(reason, "run", instances.size === 0),
  };
}

/** Safari and WebKit cannot hold the frame's CSP and sandbox the way the page needs. */
function isWebKit(win: Window): boolean {
  const { userAgent, vendor } = win.navigator;
  return (
    /Apple Computer/.test(vendor) ||
    (/AppleWebKit\//.test(userAgent) && !/Chrome\//.test(userAgent))
  );
}

interface SharedFrame {
  holds: number;
  readonly opening: Promise<ClientFrame>;
}
const sharedFrames = new Map<string, SharedFrame>();

/** The frame for one plugin build in one thread, shared by its instances while any holds it. */
export function holdClientFrame(
  win: Window,
  scope: string,
  loadModule: () => Promise<ModUiClientModule | null>,
): { readonly frame: Promise<ClientFrame>; readonly release: () => void } {
  if (isWebKit(win)) {
    return {
      frame: Promise.reject(
        new Error(
          "use Chrome, Edge or Firefox on a computer, or the Claude desktop app; this browser can't show it",
        ),
      ),
      release: () => undefined,
    };
  }
  const shared =
    sharedFrames.get(scope) ??
    (() => {
      const created: SharedFrame = {
        holds: 0,
        opening: loadModule().then((module) => {
          if (module === null) {
            throw new Error(
              "the plugin's surface module could not be fetched (not loaded, or its hooks module names no surface module)",
            );
          }
          return openClientFrame(win, module, () => {
            if (sharedFrames.get(scope) === created) sharedFrames.delete(scope);
          });
        }),
      };
      created.opening.catch(() => {
        if (sharedFrames.get(scope) === created) sharedFrames.delete(scope);
      });
      sharedFrames.set(scope, created);
      return created;
    })();
  shared.holds += 1;
  let isReleased = false;
  return {
    frame: shared.opening,
    release() {
      if (isReleased) return;
      isReleased = true;
      shared.holds -= 1;
      if (shared.holds > 0) return;
      if (sharedFrames.get(scope) === shared) sharedFrames.delete(scope);
      shared.opening.then(
        (frame) => frame.dispose("no instance holds it"),
        () => undefined,
      );
    },
  };
}
