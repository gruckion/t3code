import {
  EMPTY_MOD_UI_PANE_ROSTER,
  type ModUiAsk,
  type ModUiPaneRoster,
  type ModUiPush,
  type ModUiSiteAddress,
  type ModUiStatusLine,
} from "@t3tools/contracts/modUi";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type { ServerProviderSlashCommand } from "@t3tools/contracts/server";
import type * as Atom from "effect/reactivity/Atom";
import * as Stream from "effect/Stream";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

const MAX_HELD_TOASTS = 8;
const MAX_HELD_ASKS = 16;
const MAX_HELD_NOTICES = 16;

/**
 * A Claude thread's mod UI as a client sees it: pushes folded into state, so a component reads
 * the latest and reacts to what changed. `seq` counters let a reader act once per event.
 */
export interface ModUiThreadView {
  readonly serving: boolean;
  readonly panes: ModUiPaneRoster;
  readonly statuses: ReadonlyArray<ModUiStatusLine>;
  readonly invalidation: {
    readonly seq: number;
    readonly instances?: ReadonlyArray<ModUiSiteAddress>;
  };
  readonly log: { readonly seq: number; readonly plugin: string; readonly text: string } | null;
  readonly toasts: ReadonlyArray<{
    readonly seq: number;
    readonly plugin: string;
    readonly text: string;
    readonly timeoutMs?: number;
  }>;
  readonly asks: ReadonlyArray<{ readonly askId: string; readonly ask: ModUiAsk }>;
  readonly focus: {
    readonly seq: number;
    readonly component: string;
    readonly instanceId: string;
    readonly plugin: string;
    readonly key: string;
  } | null;
  /** The mod's last `$.ui.scroll` of a Pane or the band. */
  readonly scroll: {
    readonly seq: number;
    readonly component: string;
    readonly instanceId: string;
    readonly offset: number;
    readonly followEnd: boolean;
  } | null;
  /** `ui_notify` and `ui_notify_cancel` pushes, oldest first, for the page to act on once. */
  readonly notices: ReadonlyArray<{
    readonly seq: number;
    readonly push: Extract<ModUiPush, { type: "notify" | "notify_cancel" }>;
  }>;
  /** The session's slash commands from its last `commands_changed`; null until one arrives. */
  readonly commands: ReadonlyArray<ServerProviderSlashCommand> | null;
  readonly seq: number;
}

export const EMPTY_MOD_UI_VIEW: ModUiThreadView = {
  serving: false,
  panes: EMPTY_MOD_UI_PANE_ROSTER,
  statuses: [],
  invalidation: { seq: 0 },
  log: null,
  toasts: [],
  asks: [],
  focus: null,
  scroll: null,
  notices: [],
  commands: null,
  seq: 0,
};

export function applyModUiPush(view: ModUiThreadView, push: ModUiPush): ModUiThreadView {
  const seq = view.seq + 1;
  switch (push.type) {
    case "snapshot":
      return {
        ...view,
        seq,
        serving: push.serving,
        panes: push.panes,
        statuses: push.statuses,
        invalidation: { seq },
      };
    case "serving":
      return push.serving
        ? { ...view, seq, serving: true, invalidation: { seq } }
        : { ...EMPTY_MOD_UI_VIEW, seq };
    case "invalidate":
      return {
        ...view,
        seq,
        invalidation: push.instances === undefined ? { seq } : { seq, instances: push.instances },
      };
    case "panes":
      return { ...view, seq, panes: push.roster };
    case "status":
      return {
        ...view,
        seq,
        statuses: [
          ...view.statuses.filter((line) => line.plugin !== push.plugin),
          ...(push.text === null ? [] : [{ plugin: push.plugin, text: push.text }]),
        ],
      };
    case "log":
      return { ...view, seq, log: { seq, plugin: push.plugin, text: push.text } };
    case "toast":
      return {
        ...view,
        seq,
        toasts: [
          ...view.toasts,
          {
            seq,
            plugin: push.plugin,
            text: push.text,
            ...(push.timeoutMs === undefined ? {} : { timeoutMs: push.timeoutMs }),
          },
        ].slice(-MAX_HELD_TOASTS),
      };
    case "notify":
    case "notify_cancel":
      return { ...view, seq, notices: [...view.notices, { seq, push }].slice(-MAX_HELD_NOTICES) };
    case "commands":
      return { ...view, seq, commands: push.commands };
    case "ask":
      return {
        ...view,
        seq,
        asks: [...view.asks, { askId: push.askId, ask: push.ask }].slice(-MAX_HELD_ASKS),
      };
    case "focus":
      return {
        ...view,
        seq,
        focus: {
          seq,
          component: push.component,
          instanceId: push.instanceId,
          plugin: push.plugin,
          key: push.key,
        },
      };
    case "scroll":
      return {
        ...view,
        seq,
        scroll: {
          seq,
          component: push.component,
          instanceId: push.instanceId,
          offset: push.offset,
          followEnd: push.followEnd === true,
        },
      };
  }
}

export function createModUiEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    /** The open Claude thread's mod UI, while a surface of it is mounted. */
    view: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:mod-ui:view",
      tag: WS_METHODS.modUiSubscribe,
      idleTtlMs: 0,
      transform: (pushes) =>
        pushes.pipe(
          Stream.scan(() => EMPTY_MOD_UI_VIEW, applyModUiPush),
          Stream.filter((view) => view !== EMPTY_MOD_UI_VIEW),
        ),
    }),
    render: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:mod-ui:render",
      tag: WS_METHODS.modUiRender,
    }),
    act: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:mod-ui:act",
      tag: WS_METHODS.modUiAct,
    }),
    clientModule: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:mod-ui:client-module",
      tag: WS_METHODS.modUiClientModule,
    }),
    panes: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:mod-ui:panes",
      tag: WS_METHODS.modUiPanes,
    }),
    answer: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:mod-ui:answer",
      tag: WS_METHODS.modUiAnswer,
    }),
  };
}
