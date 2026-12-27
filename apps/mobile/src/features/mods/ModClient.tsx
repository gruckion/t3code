/*
 * apps/web/src/claudeMods/client/ModClientFrame.tsx for React Native. The plugin's surface module
 * runs in a hidden web view, the app's stand-in for Desktop's sandboxed frame: the frame's own
 * CSP allows no network and only the pinned boot script. The trees it returns draw natively.
 */
import {
  type ClientListens,
  clientBootDocument,
  clientEngineTree,
  clientListensOf,
} from "@t3tools/client-runtime/mod-client";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  type ModUiAction,
  ModUiClientEvent,
  type ModUiClientNode,
  type ModUiNode,
  normalizeModUiTree,
} from "@t3tools/contracts/modUi";
import * as Crypto from "expo-crypto";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { AppState, View, type GestureResponderEvent } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { WebView, type WebViewMessageEvent } from "react-native-webview";

import { modUiEnvironment } from "../../state/modUi";
import { useAtomCommand } from "../../state/use-atom-command";
import { notePress } from "./modActivation";
import { boxStyle, MOD_LINE, MOD_MONO_CELL } from "./modStyles";
import { ModTree, type ModTreeHandlers } from "./ModTree";
import { useModTokens } from "./ModUiThread";

const LOAD_LIMIT_MS = 10_000;
const MAX_TREE_CHARS = 262_144;
const MAX_POST_CHARS = 100_000;
const MAX_TIMERS = 32;
const POINTER_MOVE_MS = 16;

/*
 * Runs before the frame's document, outside its CSP. The boot script asks its parent for a port;
 * a top-level page is its own parent, so this hands it one and relays the port to the app.
 */
const BRIDGE = `(function () {
  var native = window.ReactNativeWebView;
  var channel = new MessageChannel();
  var joined = false;
  window.addEventListener('message', function (ev) {
    var d = ev.data;
    if (joined || ev.source !== window || !d || d.type !== 'ready') return;
    joined = true;
    channel.port1.onmessage = function (m) { native.postMessage(JSON.stringify(m.data)); };
    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'port', handshake: d.handshake }, source: window, ports: [channel.port2],
    }));
    native.postMessage(JSON.stringify({ type: '__joined' }));
  });
  window.__t3ClientSend = function (text) { channel.port1.postMessage(JSON.parse(text)); };
})(); true;`;

const read = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

function parseJson(text: string): { readonly value: unknown } | null {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return null;
  }
}

const faultReason = (value: unknown) =>
  typeof value === "string" && value !== "" ? value.slice(0, 200) : "the module threw";
const phaseOf = (during: unknown) =>
  during === "mount" ? "load" : during === "render" ? "render" : "run";

const NO_LISTENS: ClientListens = {
  pointer: false,
  key: false,
  focus: false,
  motion: false,
  beneath: false,
};

interface FrameState {
  isJoined: boolean;
  isLoaded: boolean;
  isGone: boolean;
  isAwaiting: boolean;
  listens: ClientListens;
  queued: Array<string>;
  readonly timers: Map<number, ReturnType<typeof setInterval>>;
  scheduled: ReturnType<typeof setTimeout> | null;
  lastMove: number;
}

const clientProps = (node: ModUiClientNode): unknown =>
  node.props.props === undefined ? null : node.props.props;

const sendScript = (text: string) => `window.__t3ClientSend(${JSON.stringify(text)}); true;`;

export interface ModClientProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly component: string;
  readonly instanceId: string;
  readonly node: ModUiClientNode;
  /** The column width the node sits in, for its `width` and `height`. */
  readonly cell: number;
}

/** One `Client` element: its plugin's module in a hidden web view, its trees drawn natively. */
export function ModClient(props: ModClientProps) {
  const { environmentId, threadId, component, instanceId, node } = props;
  const plugin = node.owner.plugin;
  const module = node.props.module;
  const clientModule = useAtomCommand(modUiEnvironment.clientModule, { reportFailure: false });
  const act = useAtomCommand(modUiEnvironment.act, { reportFailure: false });
  const tokens = useModTokens();
  const reduceMotion = useReducedMotion();
  const webRef = useRef<WebView<object>>(null);
  const [frame, setFrame] = useState<{ readonly html: string } | null>(null);
  const [tree, setTree] = useState<ModUiNode | null>(null);
  const [size, setSize] = useState({ columns: 0, rows: 0 });
  const state = useRef<FrameState>({
    isJoined: false,
    isLoaded: false,
    isGone: false,
    isAwaiting: false,
    listens: NO_LISTENS,
    queued: [],
    timers: new Map(),
    scheduled: null,
    lastMove: 0,
  });

  const address = { plugin, component, instanceId, client: node.props.key, module };
  const send = useEffectEvent((action: ModUiAction) =>
    act({ environmentId, input: { threadId, action } }),
  );
  const fault = useEffectEvent((phase: "load" | "render" | "run", reason: string) => {
    void send({ subtype: "ui_client_fault", ...address, phase, reason: reason.slice(0, 200) });
  });
  const toFrame = (message: Record<string, unknown>) => {
    const current = state.current;
    if (current.isGone) return;
    const text = JSON.stringify({ ...message, id: 1 });
    if (current.isJoined) webRef.current?.injectJavaScript(sendScript(text));
    else current.queued.push(text);
  };
  const askRender = () => {
    state.current.isAwaiting = true;
    toFrame({ type: "render" });
  };
  const tearDown = (reason: string, phase: "load" | "render" | "run") => {
    const current = state.current;
    if (current.isGone) return;
    current.isGone = true;
    for (const timer of current.timers.values()) clearInterval(timer);
    current.timers.clear();
    setFrame(null);
    fault(phase, reason);
  };

  const frameKey = JSON.stringify([environmentId, threadId, plugin]);
  const loadFrame = useEffectEvent((_frameKey: string, isClosed: () => boolean) =>
    clientModule({ environmentId, input: { threadId, plugin } }).then((result) => {
      if (isClosed()) return;
      if (result._tag !== "Success") {
        fault(
          "load",
          "the plugin's surface module could not be fetched (not loaded, or its hooks module names no surface module)",
        );
        return;
      }
      setFrame({ html: clientBootDocument(Crypto.randomUUID().replaceAll("-", ""), result.value) });
    }),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Fetches the plugin's surface module over RPC and builds the frame's document for it.
  useEffect(() => {
    let isClosed = false;
    void loadFrame(frameKey, () => isClosed);
    const timers = state.current.timers;
    return () => {
      isClosed = true;
      for (const timer of timers.values()) clearInterval(timer);
      timers.clear();
    };
  }, [frameKey]);

  const giveUp = useEffectEvent(() => {
    if (!state.current.isLoaded) tearDown(`did not load: waited ${LOAD_LIMIT_MS}ms`, "load");
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Gives up on a frame whose module never settled, as Desktop does after 10 s.
  useEffect(() => {
    if (frame === null) return undefined;
    const timer = setTimeout(giveUp, LOAD_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [frame]);

  const onMessage = (event: WebViewMessageEvent) => {
    const current = state.current;
    if (current.isGone) return;
    const parsed = parseJson(event.nativeEvent.data);
    const data = parsed === null ? null : parsed.value;
    const kind = read(data, "type");
    const text = read(data, "text");
    const timer = read(data, "timer");
    switch (kind) {
      case "__joined": {
        if (current.isJoined) return;
        current.isJoined = true;
        // The mount goes first; what was asked before the port joined follows it.
        const waiting = current.queued;
        current.queued = [];
        webRef.current?.injectJavaScript(sendScript(JSON.stringify(mountMessage())));
        for (const text of waiting) webRef.current?.injectJavaScript(sendScript(text));
        askRender();
        return;
      }
      case "loaded":
        current.isLoaded = true;
        return;
      case "failed":
        return tearDown(`did not load: ${faultReason(read(data, "message"))}`, "load");
      case "rendered": {
        if (typeof text !== "string" || !current.isAwaiting) return;
        current.isAwaiting = false;
        current.listens = clientListensOf(read(data, "listens"));
        const json = text.length > MAX_TREE_CHARS ? null : parseJson(text);
        const next =
          json === null ? null : normalizeModUiTree(clientEngineTree(json.value, plugin));
        if (next === null) {
          fault(
            "render",
            "returned a tree the page cannot draw (malformed, past its bounds, or with a tag it does not take: draw with Box, Text, Button, Input, Select and Svg)",
          );
          return;
        }
        setTree(
          typeof next === "string"
            ? next
            : { type: "Box", props: { mono: true }, children: [next] },
        );
        return;
      }
      case "fault":
        return fault(phaseOf(read(data, "during")), faultReason(read(data, "message")));
      case "schedule":
        if (current.scheduled !== null) return;
        current.scheduled = setTimeout(() => {
          current.scheduled = null;
          askRender();
        }, 16);
        return;
      case "post": {
        if (typeof text !== "string") return;
        if (text.length > MAX_POST_CHARS) {
          fault(
            "run",
            `post: the data serializes to ${text.length} characters, over the 100000 limit; not sent`,
          );
          return;
        }
        const posted = parseJson(text);
        if (posted === null) {
          fault("run", "post: the data is not JSON; not sent");
          return;
        }
        void send({ subtype: "ui_message", ...address, data: posted.value }).then((result) => {
          if (result._tag !== "Success" || read(result.value, "handled") !== true) return;
          const props = read(result.value, "props");
          if (props === undefined) return;
          toFrame({ type: "setProps", props });
          askRender();
        });
        return;
      }
      case "startTimer": {
        const ms = read(data, "ms");
        if (typeof timer !== "number" || typeof ms !== "number" || current.timers.has(timer))
          return;
        if (current.timers.size >= MAX_TIMERS) {
          fault("run", "holds more than 32 timers at once; every() unbounded");
          return;
        }
        current.timers.set(
          timer,
          setInterval(
            () => toFrame({ type: "tick", timer }),
            Math.max(16, Number.isFinite(ms) ? ms : 0),
          ),
        );
        return;
      }
      case "stopTimer":
        if (typeof timer !== "number") return;
        clearInterval(current.timers.get(timer));
        current.timers.delete(timer);
        return;
    }
  };

  const mountMessage = useEffectEvent(() => ({
    type: "mount",
    id: 1,
    module,
    props: clientProps(node),
    columns: size.columns,
    rows: size.rows,
    isWindowFocused: AppState.currentState === "active",
    isMotionReduced: reduceMotion,
  }));

  const propsKey = JSON.stringify(clientProps(node));
  const sentPropsKey = useRef(propsKey);
  const sendProps = useEffectEvent((key: string) => {
    if (key === sentPropsKey.current) return;
    sentPropsKey.current = key;
    toFrame({ type: "setProps", props: clientProps(node) });
    askRender();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Forwards new props from the mod's tree to the module in its frame.
  useEffect(() => sendProps(propsKey), [propsKey]);

  const sendFocus = useEffectEvent((isFocused: boolean) => {
    if (!state.current.listens.focus) return;
    toFrame({ type: "setWindowFocused", isFocused });
    askRender();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The app leaving the foreground is the window losing focus, for a module that listens.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) =>
      sendFocus(next === "active"),
    );
    return () => subscription.remove();
  }, []);

  const sendMotion = useEffectEvent((isReduced: boolean) => {
    if (!state.current.listens.motion) return;
    toFrame({ type: "setMotionReduced", isReduced });
    askRender();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Tells a listening module the system's reduce-motion setting changed.
  useEffect(() => sendMotion(reduceMotion), [reduceMotion]);

  const press = (held: number, key: string, event: typeof ModUiClientEvent.Type) => {
    notePress();
    void send({ subtype: "ui_client_press", ...address, element: key, event }).then((result) => {
      if (result._tag !== "Success") return;
      const reached = read(result.value, "reached");
      if (read(result.value, "handled") === true && reached !== undefined) {
        toFrame({ type: "held", held, event: reached });
      }
    });
  };
  const handlers: ModTreeHandlers = {
    press: (at) => press(at.handle, at.key, { type: "press" }),
    input: (at) => press(at.handle, at.key, { type: "input", kind: at.kind, value: at.value }),
    select: (at) => press(at.handle, at.key, { type: "select", value: at.value }),
  };

  const pointer = (type: "down" | "move" | "up", event: GestureResponderEvent) => {
    const { locationX, locationY } = event.nativeEvent;
    const fine = { x: locationX / MOD_MONO_CELL, y: locationY / MOD_LINE };
    toFrame({
      type: "pointer",
      event: { type, x: Math.floor(fine.x), y: Math.floor(fine.y), fine, button: "left" },
    });
  };
  const hearsPointer = () => state.current.listens.pointer;

  const shown = boxStyle(
    {
      ...(node.props.width === undefined ? { width: "100%" } : { width: node.props.width }),
      ...(node.props.height === undefined ? {} : { height: node.props.height }),
      ...(node.props.flexGrow === undefined ? {} : { flexGrow: node.props.flexGrow }),
    },
    tokens,
    props.cell,
  );
  return (
    <View
      style={[{ minHeight: MOD_LINE }, shown]}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        const next = {
          columns: Math.max(0, Math.floor(width / MOD_MONO_CELL)),
          rows: Math.max(0, Math.floor(height / MOD_LINE)),
        };
        if (next.columns === size.columns && next.rows === size.rows) return;
        setSize(next);
        if (!state.current.isJoined) return;
        toFrame({ type: "resize", ...next });
        askRender();
      }}
      onStartShouldSetResponder={hearsPointer}
      onMoveShouldSetResponder={hearsPointer}
      onResponderGrant={(event) => pointer("down", event)}
      onResponderMove={(event) => {
        const now = Date.now();
        if (now - state.current.lastMove < POINTER_MOVE_MS) return;
        state.current.lastMove = now;
        pointer("move", event);
      }}
      onResponderRelease={(event) => pointer("up", event)}
    >
      {tree === null ? null : (
        <ModTree tree={tree} tokens={tokens} handlers={handlers} reduceMotion={reduceMotion} />
      )}
      {frame === null ? null : (
        <View
          style={{ position: "absolute", width: 0, height: 0, opacity: 0 }}
          pointerEvents="none"
        >
          <WebView
            ref={webRef}
            originWhitelist={["about:*"]}
            source={{ html: frame.html }}
            injectedJavaScriptBeforeContentLoaded={BRIDGE}
            onMessage={onMessage}
            onShouldStartLoadWithRequest={(request) => request.url === "about:blank"}
            onContentProcessDidTerminate={() => tearDown("its web view was stopped", "run")}
            onRenderProcessGone={() => tearDown("its web view was stopped", "run")}
            javaScriptEnabled
            incognito
            cacheEnabled={false}
            allowFileAccess={false}
            allowsLinkPreview={false}
            mediaPlaybackRequiresUserAction
          />
        </View>
      )}
    </View>
  );
}
