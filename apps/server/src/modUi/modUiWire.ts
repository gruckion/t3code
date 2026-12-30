import {
  type ModUiAction,
  type ModUiAsk,
  ModUiClientModule,
  MOD_UI_RENDER_SITES,
  MOD_UI_SURFACE,
  type ModUiSiteAddress,
  type ModUiPaneRoster,
  type ModUiPush,
  type ModUiRenderAnswer,
  normalizeModUiTree,
} from "@t3tools/contracts/modUi";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/**
 * The CLI's side of the mod UI protocol speaks snake_case; T3's wire is camelCase. Every CLI
 * answer and push is decoded here, once, as it enters the server.
 */

const optionalString = Schema.optionalKey(Schema.String);
const optionalNullString = Schema.optionalKey(Schema.NullOr(Schema.String));

const WirePaneRoster = Schema.Struct({
  panes: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      title: Schema.String,
      plugin: Schema.String,
      close_on_escape: Schema.optionalKey(Schema.Boolean),
      hold_toasts: Schema.optionalKey(Schema.Boolean),
      rows: Schema.optionalKey(Schema.Finite),
      columns: Schema.optionalKey(Schema.Finite),
      placement: optionalString,
      background_color: optionalString,
    }),
  ),
  shown_id: optionalNullString,
  focused_id: optionalNullString,
  focus_requested_id: optionalNullString,
});
const decodeWirePaneRosterOption = Schema.decodeUnknownOption(WirePaneRoster);

export function decodeWirePaneRoster(value: unknown): Option.Option<ModUiPaneRoster> {
  return Option.map(decodeWirePaneRosterOption(value), (roster) => ({
    panes: roster.panes.map((pane) => ({
      id: pane.id,
      title: pane.title.slice(0, 512),
      plugin: pane.plugin,
      ...(pane.close_on_escape === undefined ? {} : { closeOnEscape: pane.close_on_escape }),
      ...(pane.hold_toasts === undefined ? {} : { holdToasts: pane.hold_toasts }),
      ...(pane.rows === undefined ? {} : { rows: pane.rows }),
      ...(pane.columns === undefined ? {} : { columns: pane.columns }),
      ...(pane.placement === undefined ? {} : { placement: pane.placement }),
      ...(pane.background_color === undefined ? {} : { backgroundColor: pane.background_color }),
    })),
    shownId: roster.shown_id === undefined ? null : roster.shown_id,
    focusedId: roster.focused_id === undefined ? null : roster.focused_id,
    focusRequestedId: roster.focus_requested_id === undefined ? null : roster.focus_requested_id,
  }));
}

const WireRenderAnswer = Schema.Struct({
  tree: Schema.Unknown,
  props: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
  rewritten: Schema.optionalKey(Schema.Boolean),
  hooked: Schema.optionalKey(Schema.Boolean),
  client_modules: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
});
const decodeWireRenderAnswer = Schema.decodeUnknownOption(WireRenderAnswer);

export function decodeRenderAnswer(value: unknown): Option.Option<ModUiRenderAnswer> {
  return Option.flatMap(decodeWireRenderAnswer(value), (answer) => {
    const tree = normalizeModUiTree(answer.tree);
    return tree === null
      ? Option.none()
      : Option.some({
          tree,
          props: answer.props ?? {},
          rewritten: answer.rewritten === true,
          hooked: answer.hooked !== false,
          ...(answer.client_modules === undefined ? {} : { clientModules: answer.client_modules }),
        });
  });
}

export const decodeClientModule = Schema.decodeUnknownOption(ModUiClientModule);

const PLAIN_TEXT_LIMIT = 4_096;
/** Desktop's sanitising: control characters and line breaks read as spaces, 4096 chars at most. */
function plainModText(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").slice(0, PLAIN_TEXT_LIMIT);
}

const WirePush = Schema.Union([
  Schema.Struct({
    subtype: Schema.Literal("ui_invalidate"),
    instances: Schema.optionalKey(Schema.Array(Schema.Unknown)),
  }),
  Schema.Struct({
    subtype: Schema.Literal("ui_toast"),
    plugin: Schema.String,
    text: Schema.String,
    timeout_ms: Schema.optionalKey(Schema.Finite),
  }),
  Schema.Struct({
    subtype: Schema.Literal("ui_status"),
    plugin: Schema.String,
    text: optionalNullString,
  }),
  Schema.Struct({ subtype: Schema.Literal("ui_log"), plugin: Schema.String, text: Schema.String }),
  Schema.Struct({
    subtype: Schema.Literal("ui_scroll"),
    component: Schema.String,
    instance_id: Schema.String,
    offset: Schema.Finite,
    follow_end: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({
    subtype: Schema.Literal("ui_focus"),
    component: Schema.String,
    instance_id: Schema.String,
    plugin: Schema.String,
    key: Schema.String,
  }),
  Schema.Struct({
    subtype: Schema.Literal("ui_notify"),
    plugin: Schema.String,
    source: Schema.NonEmptyString,
    key: Schema.optionalKey(Schema.NonEmptyString),
    title: Schema.optionalKey(Schema.String),
    text: Schema.String,
    delay_ms: Schema.optionalKey(Schema.Finite),
    at: Schema.optionalKey(Schema.Finite),
    until_back: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({
    subtype: Schema.Literal("ui_notify_cancel"),
    source: Schema.NonEmptyString,
    key: Schema.optionalKey(Schema.NonEmptyString),
  }),
]);
const decodeWirePushOption = Schema.decodeUnknownOption(WirePush);

const WireInstance = Schema.Struct({
  surface: Schema.String,
  component: Schema.String,
  instance_id: Schema.String,
});
const decodeWireInstance = Schema.decodeUnknownOption(WireInstance);
const RENDER_SITES: ReadonlySet<string> = new Set(MOD_UI_RENDER_SITES);
/**
 * The sites an invalidation names on the desktop surface, as Claude Desktop reads them
 * (cbf8a083c `R`): every entry `{surface, component, instance_id}` with a component Desktop
 * draws, at most 256, else it names none and every site re-asks.
 */
function invalidatedInstances(
  instances: ReadonlyArray<unknown> | undefined,
): ReadonlyArray<ModUiSiteAddress> | undefined {
  if (instances === undefined || instances.length === 0 || instances.length > 256) return undefined;
  const named = instances.flatMap((entry) =>
    Option.toArray(decodeWireInstance(entry)).filter((site) => RENDER_SITES.has(site.component)),
  );
  if (named.length !== instances.length) return undefined;
  return named
    .filter((entry) => entry.surface === MOD_UI_SURFACE)
    .map((entry) => ({ component: entry.component, instanceId: entry.instance_id }));
}

const WireCommands = Schema.Struct({
  subtype: Schema.Literal("commands_changed"),
  commands: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      description: Schema.optionalKey(Schema.String),
      argumentHint: Schema.optionalKey(Schema.String),
    }),
  ),
});
const decodeWireCommandsOption = Schema.decodeUnknownOption(WireCommands);

/** A `commands_changed` message as the session's slash commands; none for other messages. */
export function decodeWireCommands(message: unknown): Option.Option<ModUiPush> {
  return Option.map(decodeWireCommandsOption(message), (changed) => {
    const seen = new Set<string>();
    const commands = changed.commands.flatMap((command) => {
      const name = command.name.trim();
      if (name === "" || seen.has(name)) return [];
      seen.add(name);
      const description = command.description === undefined ? "" : command.description.trim();
      const hint = command.argumentHint === undefined ? "" : command.argumentHint.trim();
      return [
        {
          name,
          ...(description === "" ? {} : { description }),
          ...(hint === "" ? {} : { input: { hint } }),
        },
      ];
    });
    return { type: "commands", commands };
  });
}

/** A `system` message whose subtype starts with `ui_`, as T3 forwards it; none for others. */
export function decodeWirePush(message: unknown): Option.Option<ModUiPush> {
  const subtype =
    typeof message === "object" && message !== null ? Reflect.get(message, "subtype") : undefined;
  if (subtype === "ui_panes") {
    return Option.map(decodeWirePaneRoster(message), (roster) => ({ type: "panes", roster }));
  }
  return Option.map(decodeWirePushOption(message), (push): ModUiPush => {
    switch (push.subtype) {
      case "ui_invalidate": {
        const instances = invalidatedInstances(push.instances);
        return instances === undefined ? { type: "invalidate" } : { type: "invalidate", instances };
      }
      case "ui_toast":
        return {
          type: "toast",
          plugin: push.plugin,
          text: plainModText(push.text).slice(0, 240),
          ...(push.timeout_ms === undefined ? {} : { timeoutMs: push.timeout_ms }),
        };
      case "ui_status":
        return {
          type: "status",
          plugin: push.plugin,
          text:
            push.text === undefined || push.text === null || push.text.length === 0
              ? null
              : plainModText(push.text),
        };
      case "ui_log":
        return { type: "log", plugin: push.plugin, text: plainModText(push.text) };
      case "ui_scroll":
        return {
          type: "scroll",
          component: push.component,
          instanceId: push.instance_id,
          offset: push.offset,
          ...(push.follow_end === undefined ? {} : { followEnd: push.follow_end }),
        };
      case "ui_focus":
        return {
          type: "focus",
          component: push.component,
          instanceId: push.instance_id,
          plugin: push.plugin,
          key: push.key,
        };
      case "ui_notify": {
        // Desktop's `Jee`: a heading that only repeats the plugin's name is dropped.
        const heading = push.title === undefined ? "" : plainModText(push.title).slice(0, 120);
        return {
          type: "notify",
          plugin: push.plugin,
          source: push.source,
          ...(push.key === undefined ? {} : { key: push.key }),
          ...(heading === "" || heading.toLowerCase() === push.plugin.toLowerCase()
            ? {}
            : { heading }),
          text: plainModText(push.text).slice(0, 400),
          ...(push.delay_ms === undefined ? {} : { delayMs: push.delay_ms }),
          ...(push.at === undefined ? {} : { at: push.at }),
          untilBack: push.until_back === true,
        };
      }
      case "ui_notify_cancel":
        return push.key === undefined
          ? { type: "notify_cancel", source: push.source }
          : { type: "notify_cancel", source: push.source, key: push.key };
    }
  });
}

const WireAsk = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("ui_copy"), text: Schema.String, plugin: optionalString }),
  Schema.Struct({ kind: Schema.Literal("ui_prompt_read") }),
  Schema.Struct({
    kind: Schema.Literal("ui_prompt_fill"),
    text: Schema.String,
    mode: Schema.optionalKey(Schema.Literals(["replace", "append", "insert"])),
  }),
  Schema.Struct({ kind: Schema.Literal("ui_prompt_suggest"), text: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("ui_read_selection") }),
]);
const decodeWireAskOption = Schema.decodeUnknownOption(WireAsk);

/** A CLI-to-host ask, as the SDK hands it to a `setUiHost` handler (subtype dropped). */
export function decodeWireAsk(kind: ModUiAsk["kind"], request: unknown): Option.Option<ModUiAsk> {
  const fields = typeof request === "object" && request !== null ? request : {};
  return Option.map(decodeWireAskOption({ ...fields, kind }), (ask): ModUiAsk =>
    ask.kind === "ui_prompt_fill" ? { ...ask, mode: ask.mode ?? "replace" } : ask,
  );
}

const snakeCase = (key: string) => key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

/** T3's camelCase action as the CLI's control request body; nested values pass as they are. */
export function wireAction(action: ModUiAction): {
  readonly subtype: `ui_${string}`;
  readonly [field: string]: unknown;
} {
  const body: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(action)) body[snakeCase(key)] = value;
  return { ...body, subtype: action.subtype };
}
