/*
 * Ported from Claude Desktop 7.37095.0 (ion-dist.asar c2719cf1b-BsXEVHH6.js: the Client instance
 * controller near `ql`, `tu`, `$l`). Mounts one Client node in its plugin's frame, draws the
 * trees the module returns (Box, Text, Button, Input, Select and Svg, on mono cells), and routes
 * presses, posts, timers and faults to the CLI.
 */
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  type ModUiAction,
  type ModUiClientNode,
  normalizeModUiTree,
} from "@t3tools/contracts/modUi";
import { useEffect, useEffectEvent, useRef } from "react";

import { modUiEnvironment } from "~/state/modUi";
import { observeResize } from "~/lib/observeResize";
import { useAtomCommand } from "~/state/use-atom-command";

import desktopShadowCss from "../engine/desktopShadow.css?inline";
import desktopTokensCss from "../engine/desktopTokens.css?inline";
import { drawTree, type ElementAddress } from "../engine/render";
import { notePress } from "../activation";
import { type ClientAttachment, type ClientListens, holdClientFrame } from "./frame";

const CLIENT_TYPES = new Set(["Box", "Text", "Button", "Input", "Select", "Svg"]);
const CLIENT_ROOT_CSS =
  "*{box-sizing:border-box;margin:0;padding:0;border:0 solid;border-color:var(--cds-border);scrollbar-width:thin}img{display:block;vertical-align:middle;max-width:100%;height:auto;flex-shrink:0}";
const MAX_TREE_CHARS = 262_144;
const MAX_POST_CHARS = 100_000;
const MAX_TIMERS = 32;
const POINTER_MOVE_MS = 16;

const POINTER_BUTTONS = ["left", "middle", "right"] as const;
/** The buttons still held during a move, as the `buttons` bitmask names them. */
const HELD_BUTTONS: Readonly<Record<number, (typeof POINTER_BUTTONS)[number]>> = {
  1: "left",
  4: "middle",
  2: "right",
};
const KEY_NAMES: Readonly<Record<string, string>> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  PageUp: "pageup",
  PageDown: "pagedown",
  Home: "home",
  End: "end",
  Enter: "return",
  Tab: "tab",
  Backspace: "backspace",
  Delete: "delete",
  " ": "space",
};
/** A key as a module hears it: a named key or one character, Alt reading as meta. */
function clientKey(event: KeyboardEvent): Record<string, unknown> | null {
  const named = KEY_NAMES[event.key];
  const key =
    named ?? (event.key === "Escape" || [...event.key].length !== 1 ? undefined : event.key);
  if (key === undefined) return null;
  return {
    key,
    ...(event.ctrlKey ? { ctrl: true } : {}),
    ...(event.shiftKey ? { shift: true } : {}),
    ...(event.metaKey || event.altKey ? { meta: true } : {}),
  };
}
/** A press on one of the module's own controls stays with that control. */
const isOnControl = (event: Event, host: HTMLElement) => {
  const target = event.composedPath()[0];
  return (
    target instanceof Element &&
    target !== host &&
    target.closest("button,input,select,textarea,form,a") !== null
  );
};

/** Module output is untrusted text; malformed JSON reads as nothing. */
function parseJson(text: string): { readonly value: unknown } | null {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return null;
  }
}

const read = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

/** A module's tree names controls by `held` handles; the engine draws `press` owners. */
function asEngineTree(value: unknown, plugin: string): unknown {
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
      ? { children: children.map((child: unknown) => asEngineTree(child, plugin)) }
      : {}),
    ...(typeof held === "number" ? { press: { plugin, handle: held } } : {}),
  };
}

export interface ModClientFrameProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly component: string;
  readonly instanceId: string;
  readonly node: ModUiClientNode;
}

export function ModClientFrame(props: ModClientFrameProps) {
  const { environmentId, threadId, component, instanceId, node } = props;
  const plugin = node.owner.plugin;
  const clientModule = useAtomCommand(modUiEnvironment.clientModule, { reportFailure: false });
  const act = useAtomCommand(modUiEnvironment.act, { reportFailure: false });
  const hostRef = useRef<HTMLDivElement>(null);
  const attachmentRef = useRef<ClientAttachment | null>(null);
  const askRenderRef = useRef<() => void>(() => undefined);
  const propsKey = JSON.stringify(node.props.props ?? null);

  const address = {
    plugin,
    component,
    instanceId,
    client: node.props.key,
    module: node.props.module,
  };
  const send = useEffectEvent((action: ModUiAction) =>
    act({ environmentId, input: { threadId, action } }),
  );
  const loadModule = useEffectEvent(() =>
    clientModule({ environmentId, input: { threadId, plugin } }).then((result) =>
      result._tag === "Success" ? result.value : null,
    ),
  );
  const fault = useEffectEvent((phase: "load" | "render" | "run", reason: string) => {
    void send({ subtype: "ui_client_fault", ...address, phase, reason: reason.slice(0, 200) });
  });
  const press = useEffectEvent(
    (
      element: string,
      held: number,
      event: { readonly type: "press" } | Record<string, unknown>,
    ) => {
      notePress();
      return send({
        subtype: "ui_client_press",
        ...address,
        element,
        event:
          read(event, "type") === "select"
            ? { type: "select", value: String(read(event, "value")) }
            : read(event, "type") === "input"
              ? {
                  type: "input",
                  kind: read(event, "kind") === "submit" ? "submit" : "change",
                  value: String(read(event, "value")),
                }
              : { type: "press" },
      }).then((result) => {
        if (result._tag !== "Success") return;
        const reached = read(result.value, "reached");
        if (read(result.value, "handled") === true && reached !== undefined) {
          attachmentRef.current?.send({ type: "held", held, event: reached });
        }
      });
    },
  );
  const message = useEffectEvent((data: unknown) =>
    send({ subtype: "ui_message", ...address, data }).then((result) => {
      if (result._tag !== "Success" || read(result.value, "handled") !== true) return;
      const next = read(result.value, "props");
      if (next !== undefined) {
        attachmentRef.current?.send({ type: "setProps", props: next });
        askRenderRef.current();
      }
    }),
  );

  const module = node.props.module;
  const currentProps = useEffectEvent(() => node.props.props ?? null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Holds this instance's mount in the plugin's sandboxed frame, with its timers and size observer, until unmount.
  useEffect(() => {
    const host = hostRef.current;
    if (host === null) return;
    const root = host.shadowRoot ?? host.attachShadow({ mode: "open", delegatesFocus: true });
    const sheets = [desktopTokensCss, desktopShadowCss, CLIENT_ROOT_CSS].map((css) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      return sheet;
    });
    root.adoptedStyleSheets = sheets;
    const probe = document.createElement("span");
    probe.setAttribute("style", "position:absolute;visibility:hidden;width:1ch;height:1lh");
    root.replaceChildren(probe);
    const cells = () => {
      const cell = probe.getBoundingClientRect();
      const box = host.getBoundingClientRect();
      return cell.width <= 0 || cell.height <= 0
        ? { columns: 0, rows: 0 }
        : {
            columns: Math.max(0, Math.floor((box.width + 1 / 64) / cell.width)),
            rows: Math.max(0, Math.floor(box.height / cell.height)),
          };
    };
    let isAwaiting = false;
    let isClosed = false;
    let listens: ClientListens = {
      pointer: false,
      key: false,
      focus: false,
      motion: false,
      beneath: false,
    };
    const cursor = { x: 0, y: 0 };
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let isWindowFocused = document.hasFocus();
    let size = cells();
    const timers = new Map<number, number>();
    let scheduled: number | undefined;
    const askRender = () => {
      if (attachmentRef.current === null) return;
      isAwaiting = true;
      attachmentRef.current.send({ type: "render" });
    };
    askRenderRef.current = askRender;
    const handlers = {
      press: (at: ElementAddress) => void press(at.key, at.handle, { type: "press" }),
      input: (at: ElementAddress & { kind: "change" | "submit"; value: string }) =>
        void press(at.key, at.handle, { type: "input", kind: at.kind, value: at.value }),
      select: (at: ElementAddress & { value: string }) =>
        void press(at.key, at.handle, { type: "select", value: at.value }),
    };
    const held = holdClientFrame(window, [threadId, plugin].join("\0"), loadModule);
    held.frame.then(
      (frame) => {
        if (isClosed) return;
        attachmentRef.current = frame.attach(
          {
            isAwaitingRender: () => isAwaiting,
            onRendered: (text, heard) => {
              isAwaiting = false;
              listens = heard;
              host.setAttribute("tabindex", heard.key ? "0" : "-1");
              const parsed = text.length > MAX_TREE_CHARS ? null : parseJson(text);
              const tree =
                parsed === null ? null : normalizeModUiTree(asEngineTree(parsed.value, plugin));
              if (tree === null) {
                fault(
                  "render",
                  "returned a tree the page cannot draw (malformed, past its bounds, or with a tag it does not take: draw with Box, Text, Button, Input, Select and Svg)",
                );
                return;
              }
              const drawn = drawTree(
                typeof tree === "string"
                  ? tree
                  : { type: "Box", props: { mono: true }, children: [tree] },
                handlers,
              );
              const style = document.createElement("style");
              style.textContent = drawn.hoverRules.join("");
              root.replaceChildren(probe, style, ...(drawn.root === null ? [] : [drawn.root]));
            },
            onFault: (reason, phase) => fault(phase, reason),
            onSchedule: () => {
              if (scheduled !== undefined) return;
              scheduled = requestAnimationFrame(() => {
                scheduled = undefined;
                askRender();
              });
            },
            onPost: (text) => {
              if (text.length > MAX_POST_CHARS) {
                fault(
                  "run",
                  `post: the data serializes to ${text.length} characters, over the 100000 limit; not sent`,
                );
                return;
              }
              const parsed = parseJson(text);
              if (parsed === null) {
                fault("run", "post: the data is not JSON; not sent");
                return;
              }
              void message(parsed.value);
            },
            onStartTimer: (timer, ms) => {
              if (timers.has(timer)) return;
              if (timers.size >= MAX_TIMERS) {
                fault("run", "holds more than 32 timers at once; every() unbounded");
                return;
              }
              timers.set(
                timer,
                window.setInterval(
                  () => attachmentRef.current?.send({ type: "tick", timer }),
                  Math.max(16, Number.isFinite(ms) ? ms : 0),
                ),
              );
            },
            onStopTimer: (timer) => {
              window.clearInterval(timers.get(timer));
              timers.delete(timer);
            },
          },
          {
            module,
            props: currentProps(),
            columns: size.columns,
            rows: size.rows,
            isWindowFocused,
            isMotionReduced: motionQuery.matches,
          },
        );
        askRender();
      },
      (error: unknown) => fault("load", error instanceof Error ? error.message : String(error)),
    );
    // Pointer and keys reach a module that listens for them (Desktop's `ze`, `Ke`).
    const sendPointer = (
      type: "down" | "up" | "move" | "enter" | "leave",
      event: PointerEvent,
      button: string | undefined,
    ) => {
      const attachment = attachmentRef.current;
      if (attachment === null || !listens.pointer) return;
      if (type !== "move") flushMove();
      const cell = probe.getBoundingClientRect();
      const box = host.getBoundingClientRect();
      const fine =
        type === "enter" || type === "leave" || cell.width <= 0 || cell.height <= 0
          ? null
          : {
              x: (event.clientX - box.left) / cell.width,
              y: (event.clientY - box.top) / cell.height,
            };
      if (fine !== null) {
        cursor.x = Math.floor(fine.x);
        cursor.y = Math.floor(fine.y);
      }
      attachment.send({
        type: "pointer",
        event: {
          type,
          x: cursor.x,
          y: cursor.y,
          ...(fine === null ? {} : { fine }),
          ...(button === undefined ? {} : { button }),
          ...(event.shiftKey ? { shift: true } : {}),
          ...(event.altKey ? { alt: true } : {}),
          ...(event.ctrlKey ? { ctrl: true } : {}),
        },
      });
    };
    let pendingMove: PointerEvent | undefined;
    let moveTimer: number | undefined;
    const offerMove = (event: PointerEvent) => {
      if (moveTimer !== undefined) {
        pendingMove = event;
        return;
      }
      pendingMove = undefined;
      moveTimer = window.setTimeout(() => {
        moveTimer = undefined;
        if (pendingMove !== undefined) offerMove(pendingMove);
      }, POINTER_MOVE_MS);
      sendPointer("move", event, HELD_BUTTONS[event.buttons]);
    };
    function flushMove() {
      const event = pendingMove;
      pendingMove = undefined;
      if (event !== undefined) sendPointer("move", event, HELD_BUTTONS[event.buttons]);
    }
    const hasCapture = (pointerId: number) => {
      try {
        return host.hasPointerCapture(pointerId);
      } catch {
        return false;
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (isOnControl(event, host)) return;
      if (listens.key) host.focus({ preventScroll: true });
      if (!listens.pointer) return;
      event.preventDefault();
      try {
        host.setPointerCapture(event.pointerId);
      } catch {
        // A pointer that already left cannot be captured; the press still counts.
      }
      sendPointer("down", event, POINTER_BUTTONS[event.button]);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (listens.pointer && (!isOnControl(event, host) || hasCapture(event.pointerId))) {
        offerMove(event);
      }
    };
    const onPointerUp = (event: PointerEvent) => {
      if (hasCapture(event.pointerId)) host.releasePointerCapture(event.pointerId);
      else if (isOnControl(event, host)) return;
      sendPointer("up", event, POINTER_BUTTONS[event.button]);
    };
    const onPointerEnter = (event: PointerEvent) => sendPointer("enter", event, undefined);
    const onPointerLeave = (event: PointerEvent) => sendPointer("leave", event, undefined);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target !== host) return;
      if (event.key === "Escape") {
        host.blur();
        return;
      }
      if (event.key === "Tab") return;
      const key = clientKey(event);
      const attachment = attachmentRef.current;
      if (attachment === null || !listens.key || key === null) return;
      event.preventDefault();
      event.stopPropagation();
      attachment.send({ type: "key", event: key });
    };
    const onWindowFocus = () => {
      const next = document.hasFocus();
      if (next === isWindowFocused) return;
      isWindowFocused = next;
      if (listens.focus) {
        attachmentRef.current?.send({ type: "setWindowFocused", isFocused: next });
        askRender();
      }
    };
    const onMotion = () => {
      if (!listens.motion) return;
      attachmentRef.current?.send({ type: "setMotionReduced", isReduced: motionQuery.matches });
      askRender();
    };
    host.addEventListener("pointerdown", onPointerDown);
    host.addEventListener("pointermove", onPointerMove);
    host.addEventListener("pointerup", onPointerUp);
    host.addEventListener("pointerenter", onPointerEnter);
    host.addEventListener("pointerleave", onPointerLeave);
    host.addEventListener("keydown", onKeyDown);
    window.addEventListener("focus", onWindowFocus);
    window.addEventListener("blur", onWindowFocus);
    motionQuery.addEventListener("change", onMotion);
    const stopObserving = observeResize(host, () => {
      const next = cells();
      if (next.columns === size.columns && next.rows === size.rows) return;
      size = next;
      attachmentRef.current?.send({ type: "resize", ...next });
      askRender();
    });
    return () => {
      isClosed = true;
      stopObserving();
      window.clearTimeout(moveTimer);
      host.removeEventListener("pointerdown", onPointerDown);
      host.removeEventListener("pointermove", onPointerMove);
      host.removeEventListener("pointerup", onPointerUp);
      host.removeEventListener("pointerenter", onPointerEnter);
      host.removeEventListener("pointerleave", onPointerLeave);
      host.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("focus", onWindowFocus);
      window.removeEventListener("blur", onWindowFocus);
      motionQuery.removeEventListener("change", onMotion);
      for (const timer of timers.values()) window.clearInterval(timer);
      if (scheduled !== undefined) cancelAnimationFrame(scheduled);
      attachmentRef.current?.detach();
      attachmentRef.current = null;
      askRenderRef.current = () => undefined;
      held.release();
    };
  }, [threadId, plugin, module]);

  // New props from the mod's own tree reach the module without a remount.
  const sentPropsKey = useRef(propsKey);
  const sendProps = useEffectEvent((key: string) => {
    if (key === sentPropsKey.current) return;
    sentPropsKey.current = key;
    attachmentRef.current?.send({ type: "setProps", props: node.props.props ?? null });
    askRenderRef.current();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Forwards new props from the mod's tree to the module in its frame.
  useEffect(() => sendProps(propsKey), [propsKey]);

  return (
    <div
      ref={hostRef}
      data-client-root=""
      tabIndex={-1}
      style={{ display: "grid", minHeight: "1lh", width: "100%", height: "100%" }}
    />
  );
}
