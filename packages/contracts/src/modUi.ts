import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

import { ThreadId } from "./baseSchemas.ts";
import { ServerProviderSlashCommand } from "./server.ts";

/**
 * Claude Code mod UI: the CLI serves `ui.render` trees and pushes over the stream-json control
 * channel once it advertises `ui_surface_v1`. T3 claims the `desktop` surface, so every mod
 * written for Claude Desktop draws here unchanged. Tree limits and the per-node rules (an
 * invalid node becomes a fragment that keeps its children) follow Claude Desktop 7.37095.0.
 */
export const MOD_UI_SURFACE = "desktop";
export const MOD_UI_CAPABILITY = "ui_surface_v1";
export const MOD_UI_MAX_NODES = 2_000;
export const MOD_UI_MAX_DEPTH = 32;

const PluginName = Schema.String.check(Schema.isMaxLength(256));
const ModUiScalar = Schema.Union([Schema.String, Schema.Finite, Schema.Boolean]);
export const ModUiStyleProps = Schema.Record(Schema.String, ModUiScalar);
export type ModUiStyleProps = typeof ModUiStyleProps.Type;

export const ModUiPress = Schema.Struct({ plugin: PluginName, handle: Schema.Int });
export type ModUiPress = typeof ModUiPress.Type;
const ModUiOwner = Schema.Struct({ plugin: PluginName });

const optionalString = Schema.optionalKey(Schema.String);
const optionalBoolean = Schema.optionalKey(Schema.Boolean);

export const ModUiEngineNode = Schema.Struct({ type: Schema.Literal("engine"), ref: Schema.Int });
export const ModUiButtonNode = Schema.Struct({
  type: Schema.Literal("Button"),
  props: Schema.Struct({
    key: Schema.String,
    label: Schema.String,
    hotkey: optionalString,
    action: optionalString,
    plain: optionalBoolean,
    dimColor: optionalBoolean,
    autoFocus: optionalBoolean,
    variant: Schema.optionalKey(Schema.Literals(["primary", "secondary"])),
    role: Schema.optionalKey(Schema.Literal("dismiss")),
  }),
  press: ModUiPress,
  hover: Schema.optionalKey(ModUiStyleProps),
  /** Dim Text children split a button into a label and a detail. */
  split: Schema.optionalKey(Schema.Struct({ label: Schema.String, detail: Schema.String })),
});
export type ModUiButtonNode = typeof ModUiButtonNode.Type;
export const ModUiInputNode = Schema.Struct({
  type: Schema.Literal("Input"),
  props: Schema.Struct({
    key: Schema.String,
    label: optionalString,
    placeholder: optionalString,
    value: optionalString,
    submitLabel: optionalString,
    rows: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 200 }))),
    autoFocus: optionalBoolean,
  }),
  press: ModUiPress,
});
export type ModUiInputNode = typeof ModUiInputNode.Type;
export const ModUiSelectNode = Schema.Struct({
  type: Schema.Literal("Select"),
  props: Schema.Struct({
    key: Schema.String,
    label: optionalString,
    options: Schema.Array(Schema.Struct({ value: Schema.String, label: optionalString })).check(
      Schema.isMaxLength(500),
    ),
    value: optionalString,
    autoFocus: optionalBoolean,
  }),
  press: ModUiPress,
});
export type ModUiSelectNode = typeof ModUiSelectNode.Type;
export const ModUiCodeNode = Schema.Struct({
  type: Schema.Literal("Code"),
  props: Schema.Struct({
    source: Schema.String,
    language: optionalString,
    path: optionalString,
    startLine: Schema.optionalKey(Schema.Int),
    format: Schema.optionalKey(Schema.Literals(["source", "diff"])),
    wrap: Schema.optionalKey(Schema.Literals(["wrap", "truncate-end"])),
  }),
});
export type ModUiCodeNode = typeof ModUiCodeNode.Type;
export const ModUiMarkdownNode = Schema.Struct({
  type: Schema.Literal("Markdown"),
  props: Schema.Struct({
    text: Schema.String,
    key: optionalString,
    dimColor: optionalBoolean,
    pressableLinks: Schema.optionalKey(
      Schema.Array(Schema.String.check(Schema.isMaxLength(2_048))).check(Schema.isMaxLength(500)),
    ),
  }),
  press: Schema.optionalKey(ModUiPress),
});
export type ModUiMarkdownNode = typeof ModUiMarkdownNode.Type;
const SvgSide = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 4_096 }));
export const ModUiSvgNode = Schema.Struct({
  type: Schema.Literal("Svg"),
  props: Schema.Struct({
    source: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(131_072)),
    alt: Schema.String.check(Schema.isMinLength(1)),
    width: Schema.optionalKey(SvgSide),
    height: Schema.optionalKey(SvgSide),
    isInteractive: optionalBoolean,
  }),
});
export type ModUiSvgNode = typeof ModUiSvgNode.Type;
const ClientSize = Schema.Union([Schema.Finite, Schema.String]);
export const ModUiClientNode = Schema.Struct({
  type: Schema.Literal("Client"),
  props: Schema.Struct({
    key: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
    module: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
    props: Schema.optionalKey(Schema.Unknown),
    width: Schema.optionalKey(ClientSize),
    height: Schema.optionalKey(ClientSize),
    flexGrow: Schema.optionalKey(Schema.Finite),
  }),
  /** The wire's `client: {plugin}`, renamed so web code never reads a `.client` field. */
  owner: ModUiOwner,
});
export type ModUiClientNode = typeof ModUiClientNode.Type;
export const ModUiProgressNode = Schema.Struct({
  type: Schema.Literal("Progress"),
  props: Schema.Struct({
    label: Schema.String,
    value: Schema.optionalKey(Schema.Number),
    max: Schema.optionalKey(Schema.Number),
    valueText: optionalString,
    color: optionalString,
  }),
});
export type ModUiProgressNode = typeof ModUiProgressNode.Type;
const ImageCells = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 255 }));
export const ModUiImageNode = Schema.Struct({
  type: Schema.Literal("Image"),
  props: Schema.Struct({
    key: optionalString,
    /** Only `png` and `rgba` bytes draw; a file or shm source draws the alt. */
    source: Schema.Struct({
      png: optionalString,
      rgba: optionalString,
      width: Schema.optionalKey(Schema.Int),
      height: Schema.optionalKey(Schema.Int),
    }),
    columns: ImageCells,
    rows: ImageCells,
    alt: Schema.String,
  }),
});
export type ModUiImageNode = typeof ModUiImageNode.Type;
/** The Shader element's props: an IR graph the shader module compiles, never GLSL. */
export const ModUiShaderProps = Schema.Record(Schema.String, Schema.Unknown);
export type ModUiShaderProps = typeof ModUiShaderProps.Type;

export interface ModUiTaggedNode {
  readonly type: "Box" | "Text";
  readonly props?: ModUiStyleProps;
  readonly hover?: ModUiStyleProps;
  readonly group?: { readonly plugin: string };
  readonly part?: { readonly plugin: string };
  readonly children?: ReadonlyArray<ModUiNode>;
}
export interface ModUiLinkNode {
  readonly type: "Link";
  readonly props: { readonly href: string; readonly label?: string };
  readonly children?: ReadonlyArray<ModUiNode>;
}
/** What an unknown or invalid node becomes; a Shader keeps its props here. */
export interface ModUiFragmentNode {
  readonly type: "fragment";
  readonly shader?: ModUiShaderProps;
  readonly children?: ReadonlyArray<ModUiNode>;
}
export type ModUiNode =
  | string
  | ModUiTaggedNode
  | ModUiLinkNode
  | ModUiFragmentNode
  | typeof ModUiEngineNode.Type
  | ModUiButtonNode
  | ModUiInputNode
  | ModUiSelectNode
  | ModUiCodeNode
  | ModUiMarkdownNode
  | ModUiSvgNode
  | ModUiClientNode
  | ModUiProgressNode
  | ModUiImageNode;

const ModUiChildren = Schema.optionalKey(
  Schema.Array(Schema.suspend((): Schema.Codec<ModUiNode> => ModUiNode)),
);
const ModUiTaggedNodeSchema = Schema.Struct({
  type: Schema.Literals(["Box", "Text"]),
  props: Schema.optionalKey(ModUiStyleProps),
  hover: Schema.optionalKey(ModUiStyleProps),
  group: Schema.optionalKey(ModUiOwner),
  part: Schema.optionalKey(ModUiOwner),
  children: ModUiChildren,
});
const ModUiLinkNodeSchema = Schema.Struct({
  type: Schema.Literal("Link"),
  props: Schema.Struct({
    href: Schema.String.check(Schema.isMaxLength(2_048)),
    label: optionalString,
  }),
  children: ModUiChildren,
});
const ModUiFragmentNodeSchema = Schema.Struct({
  type: Schema.Literal("fragment"),
  shader: Schema.optionalKey(ModUiShaderProps),
  children: ModUiChildren,
});
export const ModUiNode: Schema.Codec<ModUiNode> = Schema.Union([
  Schema.String,
  ModUiTaggedNodeSchema,
  ModUiLinkNodeSchema,
  ModUiFragmentNodeSchema,
  ModUiEngineNode,
  ModUiButtonNode,
  ModUiInputNode,
  ModUiSelectNode,
  ModUiCodeNode,
  ModUiMarkdownNode,
  ModUiSvgNode,
  ModUiClientNode,
  ModUiProgressNode,
  ModUiImageNode,
]);

const decodeTagged = Schema.decodeUnknownOption(
  ModUiTaggedNodeSchema.mapFields(Struct.omit(["children"])),
);
const decodeLink = Schema.decodeUnknownOption(
  ModUiLinkNodeSchema.mapFields(Struct.omit(["children"])),
);
const decodeButton = Schema.decodeUnknownOption(ModUiButtonNode);
const decodeShaderProps = Schema.decodeUnknownOption(ModUiShaderProps);
const decodeClient = Schema.decodeUnknownOption(ModUiClientNode);
type NodeDecoder = (value: unknown) => Option.Option<ModUiNode>;
/** Childless nodes: Svg and Client with children become fragments. */
const leafDecoders: Readonly<Record<string, NodeDecoder>> = {
  engine: Schema.decodeUnknownOption(ModUiEngineNode),
  Input: Schema.decodeUnknownOption(ModUiInputNode),
  Select: Schema.decodeUnknownOption(ModUiSelectNode),
  Code: Schema.decodeUnknownOption(ModUiCodeNode),
  Markdown: Schema.decodeUnknownOption(ModUiMarkdownNode),
  Progress: Schema.decodeUnknownOption(ModUiProgressNode),
  Image: Schema.decodeUnknownOption(ModUiImageNode),
  Svg: Schema.decodeUnknownOption(ModUiSvgNode),
  Client: (value) => decodeClient(isRecord(value) ? { ...value, owner: value.client } : value),
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function fragment(children: ReadonlyArray<ModUiNode> | undefined): ModUiFragmentNode {
  return children === undefined ? { type: "fragment" } : { type: "fragment", children };
}

function withChildren<T extends object>(
  node: T,
  children: ReadonlyArray<ModUiNode> | undefined,
): T & { readonly children?: ReadonlyArray<ModUiNode> } {
  return children === undefined ? node : { ...node, children };
}

const isDimText = (node: ModUiNode) =>
  typeof node !== "string" && node.type === "Text" && node.props?.dimColor === true;
function textOf(nodes: ReadonlyArray<ModUiNode>): string {
  return nodes
    .map((node) =>
      typeof node === "string" ? node : "children" in node ? textOf(node.children ?? []) : "",
    )
    .join("");
}
function buttonSplit(children: ReadonlyArray<ModUiNode> | undefined) {
  if (children === undefined || !children.some(isDimText)) return undefined;
  const squash = (nodes: ReadonlyArray<ModUiNode>) => textOf(nodes).replace(/\s+/g, " ").trim();
  const label = squash(children.filter((child) => !isDimText(child)));
  const detail = squash(children.filter(isDimText));
  return label === "" || detail === "" ? undefined : { label, detail };
}

/**
 * Turns the CLI's raw tree into typed nodes, or null when it is over the node or depth limit
 * (refused whole, as Desktop does). Validate once, where the answer enters the server.
 */
export function normalizeModUiTree(raw: unknown): ModUiNode | null {
  let nodes = 0;
  let isOver = false;
  const visit = (value: unknown, depth: number): ModUiNode => {
    nodes += 1;
    if (nodes >= MOD_UI_MAX_NODES || depth >= MOD_UI_MAX_DEPTH) {
      isOver = true;
      return { type: "fragment" };
    }
    if (typeof value === "string") return value;
    if (!isRecord(value) || typeof value.type !== "string") return { type: "fragment" };
    const rawChildren = value.children;
    const children = Array.isArray(rawChildren)
      ? rawChildren.map((child) => visit(child, depth + 1))
      : undefined;
    const { type } = value;
    if (type === "Box" || type === "Text") {
      return Option.match(decodeTagged(value), {
        onNone: () => fragment(children),
        onSome: (node) => withChildren(node, children),
      });
    }
    if (type === "Link") {
      return Option.match(decodeLink(value), {
        onNone: () => fragment(children),
        onSome: (node) =>
          withChildren(
            {
              ...node,
              props: {
                ...node.props,
                href: /^https?:/i.test(node.props.href) ? node.props.href : "",
              },
            },
            children,
          ),
      });
    }
    if (type === "Button") {
      const split = buttonSplit(children);
      return Option.match(decodeButton(value), {
        onNone: () => fragment(children),
        onSome: (node) => (split === undefined ? node : { ...node, split }),
      });
    }
    if ((type === "Svg" || type === "Client") && children !== undefined) {
      return fragment(children);
    }
    if (type === "Shader") {
      const shader = Option.getOrUndefined(decodeShaderProps(value.props));
      return shader === undefined || !shaderFits(shader)
        ? fragment(children)
        : { type: "fragment", shader, ...(children === undefined ? {} : { children }) };
    }
    const decode = Object.hasOwn(leafDecoders, type) ? leafDecoders[type] : undefined;
    return decode === undefined
      ? fragment(children)
      : Option.getOrElse(decode(value), () => fragment(children));
  };
  const tree = visit(raw, 0);
  return isOver ? null : keepFirstShader(tree);
}

function shaderFits(props: ModUiShaderProps): boolean {
  const { ir, ...rest } = props;
  return JSON.stringify(ir ?? null).length <= 524_288 && JSON.stringify(rest).length <= 1_024;
}

/** Desktop plays one shader per tree: the first, in document order. */
function keepFirstShader(tree: ModUiNode): ModUiNode {
  let found = false;
  const walk = (node: ModUiNode): ModUiNode => {
    if (typeof node === "string") return node;
    if (node.type === "fragment" && node.shader !== undefined) {
      if (found) {
        const { shader: _, ...rest } = node;
        return {
          ...rest,
          ...(rest.children === undefined ? {} : { children: rest.children.map(walk) }),
        };
      }
      found = true;
    }
    return "children" in node && node.children !== undefined
      ? { ...node, children: node.children.map(walk) }
      : node;
  };
  return walk(tree);
}

// Host -> CLI requests. T3 adds `surface` and `client_id`; the web never names them.

export const ModUiViewport = Schema.Struct({
  columns: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  rows: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  isFullscreen: optionalBoolean,
});
export type ModUiViewport = typeof ModUiViewport.Type;

const InstanceId = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256));
const ElementAddress = {
  plugin: PluginName,
  handle: Schema.Int,
  key: Schema.String,
};
const SiteAddress = { component: Schema.String, instanceId: InstanceId };
/** One render site: a component and its instance. */
export const ModUiSiteAddress = Schema.Struct(SiteAddress);
export type ModUiSiteAddress = typeof ModUiSiteAddress.Type;

/**
 * Every component Claude Desktop asks the CLI to draw (`L` in its cbf8a083c): an invalidation
 * naming any other component names none, and every site re-asks.
 */
export const MOD_UI_RENDER_SITES = [
  "AskUserQuestion",
  "UserMessage",
  "AssistantMessage",
  "ToolUse",
  "ToolResult",
  "ToolGroup",
  "ToolProgress",
  "CommandOutput",
  "Spinner",
  "TurnDuration",
  "InfoNotice",
  "SessionMode",
  "PromptHint",
  "AbovePrompt",
  "BesidePrompt",
  "AgentRow",
  "ContextMenu",
  "Pane",
  "Theme",
] as const;
const ClientAddress = {
  plugin: PluginName,
  component: Schema.String,
  instanceId: InstanceId,
  client: Schema.String,
  module: Schema.String,
};

export const ModUiRenderRequest = Schema.Struct({
  ...SiteAddress,
  props: Schema.Record(Schema.String, Schema.Unknown),
  viewport: Schema.optionalKey(ModUiViewport),
});
export type ModUiRenderRequest = typeof ModUiRenderRequest.Type;

export const ModUiClientEvent = Schema.Union([
  Schema.Struct({ type: Schema.Literal("press") }),
  Schema.Struct({
    type: Schema.Literal("input"),
    kind: Schema.Literals(["change", "submit"]),
    value: Schema.String,
  }),
  Schema.Struct({ type: Schema.Literal("select"), value: Schema.String }),
]);

/** Every request whose answer the web reads only as a plain record. */
export const ModUiAction = Schema.Union([
  Schema.Struct({
    subtype: Schema.Literal("ui_press"),
    ...ElementAddress,
    href: optionalString,
    pressId: optionalString,
  }),
  Schema.Struct({
    subtype: Schema.Literal("ui_input"),
    ...ElementAddress,
    ...SiteAddress,
    kind: Schema.Literals(["change", "submit"]),
    value: Schema.String.check(Schema.isMaxLength(16_384)),
  }),
  Schema.Struct({
    subtype: Schema.Literal("ui_select"),
    ...ElementAddress,
    ...SiteAddress,
    value: Schema.String,
  }),
  Schema.Struct({ subtype: Schema.Literal("ui_pane_show"), id: Schema.String }),
  Schema.Struct({ subtype: Schema.Literal("ui_pane_focus"), id: Schema.NullOr(Schema.String) }),
  Schema.Struct({ subtype: Schema.Literal("ui_close"), id: Schema.String }),
  /** The person scrolled a Pane or the band; the CLI answers `{moved, offset?}`. */
  Schema.Struct({
    subtype: Schema.Literal("ui_scroll"),
    ...SiteAddress,
    offset: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    /** Rows moved since the last report. */
    by: Schema.Int,
    bodyRows: Schema.Int,
    contentRows: Schema.Int,
  }),
  /** Focus moved into, around or out of a Pane or the band. */
  Schema.Struct({
    subtype: Schema.Literal("ui_focus"),
    ...SiteAddress,
    isHeld: Schema.Boolean,
    element: Schema.optionalKey(Schema.Struct({ plugin: PluginName, key: Schema.String })),
    by: Schema.optionalKey(Schema.Literals(["person", "auto"])),
  }),
  Schema.Struct({
    subtype: Schema.Literal("ui_message"),
    ...ClientAddress,
    data: Schema.Unknown,
  }),
  Schema.Struct({
    subtype: Schema.Literal("ui_client_press"),
    ...ClientAddress,
    element: Schema.String,
    event: ModUiClientEvent,
  }),
  Schema.Struct({
    subtype: Schema.Literal("ui_client_fault"),
    ...ClientAddress,
    phase: Schema.Literals(["load", "render", "run"]),
    reason: Schema.String.check(Schema.isMaxLength(200)),
  }),
]);
export type ModUiAction = typeof ModUiAction.Type;

// CLI answers, decoded on the server.

export const ModUiRenderAnswer = Schema.Struct({
  tree: ModUiNode,
  props: Schema.Record(Schema.String, Schema.Unknown),
  rewritten: Schema.Boolean,
  hooked: Schema.Boolean,
  clientModules: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
});
export type ModUiRenderAnswer = typeof ModUiRenderAnswer.Type;

export const ModUiClientModule = Schema.Struct({
  plugin: Schema.String,
  hash: Schema.String,
  modules: Schema.Array(
    Schema.Struct({ module: Schema.String, entry: Schema.String, component: Schema.String }),
  ),
  runtime: Schema.String,
  limits: Schema.Record(Schema.String, Schema.Finite),
  files: Schema.Array(Schema.Struct({ key: Schema.String, source: Schema.String })),
});
export type ModUiClientModule = typeof ModUiClientModule.Type;

export const ModUiActionAnswer = Schema.Record(Schema.String, Schema.Unknown);
export type ModUiActionAnswer = typeof ModUiActionAnswer.Type;

export const ModUiPane = Schema.Struct({
  id: Schema.String,
  title: Schema.String.check(Schema.isMaxLength(512)),
  plugin: Schema.String,
  closeOnEscape: optionalBoolean,
  holdToasts: optionalBoolean,
  rows: Schema.optionalKey(Schema.Finite),
  columns: Schema.optionalKey(Schema.Finite),
  placement: Schema.optionalKey(Schema.String),
  backgroundColor: Schema.optionalKey(Schema.String),
});
export type ModUiPane = typeof ModUiPane.Type;

export const ModUiPaneRoster = Schema.Struct({
  panes: Schema.Array(ModUiPane).check(Schema.isMaxLength(64)),
  shownId: Schema.NullOr(Schema.String),
  focusedId: Schema.NullOr(Schema.String),
  focusRequestedId: Schema.NullOr(Schema.String),
});
export type ModUiPaneRoster = typeof ModUiPaneRoster.Type;

// CLI -> host: pushes and the asks a host answers. Both reach the web on one live stream.

export const MOD_UI_ASK_KINDS = [
  "ui_copy",
  "ui_prompt_read",
  "ui_prompt_fill",
  "ui_prompt_suggest",
  "ui_read_selection",
] as const;
export const ModUiAskKind = Schema.Literals(MOD_UI_ASK_KINDS);
export type ModUiAskKind = typeof ModUiAskKind.Type;

export const ModUiAsk = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("ui_copy"), text: Schema.String, plugin: optionalString }),
  Schema.Struct({ kind: Schema.Literal("ui_prompt_read") }),
  Schema.Struct({
    kind: Schema.Literal("ui_prompt_fill"),
    text: Schema.String,
    mode: Schema.Literals(["replace", "append", "insert"]),
  }),
  Schema.Struct({ kind: Schema.Literal("ui_prompt_suggest"), text: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("ui_read_selection") }),
]);
export type ModUiAsk = typeof ModUiAsk.Type;

export const ModUiAskAnswer = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("ui_copy"), copied: Schema.Boolean }),
  Schema.Struct({
    kind: Schema.Literal("ui_prompt_read"),
    text: Schema.String,
    cursor: Schema.Int,
  }),
  Schema.Struct({ kind: Schema.Literal("ui_prompt_fill"), filled: Schema.Boolean }),
  Schema.Struct({ kind: Schema.Literal("ui_prompt_suggest"), shown: Schema.Boolean }),
  Schema.Struct({
    kind: Schema.Literal("ui_read_selection"),
    text: optionalString,
    instanceId: optionalString,
  }),
]);
export type ModUiAskAnswer = typeof ModUiAskAnswer.Type;

export const ModUiStatusLine = Schema.Struct({ plugin: Schema.String, text: Schema.String });
export type ModUiStatusLine = typeof ModUiStatusLine.Type;

export const ModUiPush = Schema.Union([
  /** First item of every subscription: what a late client needs to draw. */
  Schema.Struct({
    type: Schema.Literal("snapshot"),
    serving: Schema.Boolean,
    panes: ModUiPaneRoster,
    statuses: Schema.Array(ModUiStatusLine),
  }),
  Schema.Struct({ type: Schema.Literal("serving"), serving: Schema.Boolean }),
  Schema.Struct({
    type: Schema.Literal("invalidate"),
    /** The render sites it names, each by component and instance; none names every site. */
    instances: Schema.optionalKey(Schema.Array(ModUiSiteAddress)),
  }),
  Schema.Struct({
    type: Schema.Literal("toast"),
    plugin: Schema.String,
    text: Schema.String,
    timeoutMs: Schema.optionalKey(Schema.Finite),
  }),
  Schema.Struct({
    type: Schema.Literal("status"),
    plugin: Schema.String,
    text: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({ type: Schema.Literal("log"), plugin: Schema.String, text: Schema.String }),
  Schema.Struct({ type: Schema.Literal("panes"), roster: ModUiPaneRoster }),
  Schema.Struct({
    type: Schema.Literal("scroll"),
    component: Schema.String,
    instanceId: Schema.String,
    offset: Schema.Finite,
    followEnd: optionalBoolean,
  }),
  Schema.Struct({
    type: Schema.Literal("focus"),
    component: Schema.String,
    instanceId: Schema.String,
    plugin: Schema.String,
    key: Schema.String,
  }),
  /** An OS notification (`$.ui.notify`). */
  Schema.Struct({
    type: Schema.Literal("notify"),
    plugin: Schema.String,
    source: Schema.String,
    key: optionalString,
    heading: optionalString,
    text: Schema.String,
    /** Wait this long, or until the epoch-ms `at`; neither raises it now. */
    delayMs: Schema.optionalKey(Schema.Finite),
    at: Schema.optionalKey(Schema.Finite),
    untilBack: Schema.Boolean,
  }),
  /** Cancels one waiting notification (`key`) or all of `source`'s. */
  Schema.Struct({
    type: Schema.Literal("notify_cancel"),
    source: Schema.String,
    key: optionalString,
  }),
  /** The session's slash commands, mods' included, after a mod registered or dropped one. */
  Schema.Struct({
    type: Schema.Literal("commands"),
    commands: Schema.Array(ServerProviderSlashCommand),
  }),
  Schema.Struct({ type: Schema.Literal("ask"), askId: Schema.String, ask: ModUiAsk }),
]);
export type ModUiPush = typeof ModUiPush.Type;

export const EMPTY_MOD_UI_PANE_ROSTER: ModUiPaneRoster = {
  panes: [],
  shownId: null,
  focusedId: null,
  focusRequestedId: null,
};

// RPC payloads (web -> server).

export const ModUiSubscribeInput = Schema.Struct({ threadId: ThreadId });
export const ModUiRenderInput = Schema.Struct({ threadId: ThreadId, request: ModUiRenderRequest });
export const ModUiActInput = Schema.Struct({ threadId: ThreadId, action: ModUiAction });
export const ModUiClientModuleInput = Schema.Struct({ threadId: ThreadId, plugin: PluginName });
export const ModUiPanesInput = Schema.Struct({ threadId: ThreadId });
export const ModUiAnswerInput = Schema.Struct({
  threadId: ThreadId,
  askId: Schema.String,
  answer: ModUiAskAnswer,
});

export class ModUiRequestError extends Schema.TaggedError<ModUiRequestError>()(
  "ModUiRequestError",
  {
    threadId: ThreadId,
    reason: Schema.Literals(["not-serving", "session-stopped", "request-failed", "bad-answer"]),
    detail: Schema.optional(Schema.String),
  },
) {
  override get message(): string {
    return this.detail ?? `Mod UI request failed: ${this.reason}.`;
  }
}
