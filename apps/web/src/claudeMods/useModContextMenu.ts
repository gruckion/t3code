import {
  type ModMenuPluginRow,
  modMenuPluginRows,
} from "@t3tools/client-runtime/state/mod-ui-tree";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import { msg, useMessages } from "gt-react";
import type { MouseEvent } from "react";

import { randomUUID } from "~/lib/utils";
import { readLocalApi } from "~/localApi";
import { modUiEnvironment } from "~/state/modUi";
import { useAtomCommand } from "~/state/use-atom-command";

import { notePress } from "./activation";
import { useHookedFor, useInstanceInvalidation, useModUiThread } from "./ModUiThread";

/** Desktop names its one menu instance once per page (c95e4d2cf `Ro`). */
const MENU_INSTANCE = `menu:${randomUUID()}`;
/** Desktop waits this long for the mods' rows before it opens the menu without them. */
const MENU_WAIT_MS = 300;
const MAX_TEXT = 65_536;

/** The transcript row a right-click landed on, as Desktop names it to a mod. */
export interface ModMenuRow {
  readonly component: "UserMessage" | "AssistantMessage" | "CommandOutput";
  readonly requestId: string;
}

const ROW_COMPONENT = "data-mod-menu-component";
const ROW_ID = "data-mod-menu-row";
const isRowComponent = (value: string | null): value is ModMenuRow["component"] =>
  value === "UserMessage" || value === "AssistantMessage" || value === "CommandOutput";

/** What the right-click landed on, as Desktop's `BT` sends it. */
function menuProps(target: EventTarget): Record<string, unknown> {
  const element = target instanceof Element ? target : null;
  const rowElement = element?.closest(`[${ROW_ID}]`);
  const component = rowElement?.getAttribute(ROW_COMPONENT) ?? null;
  const requestId = rowElement?.getAttribute(ROW_ID) ?? null;
  const anchor = element?.closest("a[href]");
  const href = anchor instanceof HTMLAnchorElement ? anchor.href : null;
  const linkText = anchor?.textContent?.trim();
  const selection = window.getSelection()?.toString();
  const code = element?.closest("pre, code");
  const codeText = code?.textContent;
  return {
    ...(isRowComponent(component) && requestId !== null ? { row: { component, requestId } } : {}),
    ...(href === null || href.length > 2048
      ? {}
      : {
          link: {
            href,
            ...(linkText === undefined || linkText === "" || linkText.length > MAX_TEXT
              ? {}
              : { text: linkText }),
          },
        }),
    ...(selection === undefined || selection.trim() === "" || selection.length > MAX_TEXT
      ? {}
      : { selection: { text: selection } }),
    ...(code === null || code === undefined || codeText === null || codeText === undefined
      ? {}
      : codeText.length > MAX_TEXT
        ? {}
        : { code: { text: codeText, isBlock: code.tagName === "PRE" } }),
  };
}

/**
 * Shows an app menu with the mods' rows added after its own items, and runs a mod row when it
 * is picked. Returns the app item that was picked, or null.
 */
export type ModMenuShow = <T extends string>(
  items: readonly ContextMenuItem<T>[],
  show: (items: readonly ContextMenuItem[]) => Promise<string | null>,
) => Promise<T | null>;

/**
 * Right-click in a Claude thread whose CLI serves mod UI: Desktop asks the mods for
 * `ContextMenu` with what was clicked, waits up to 300 ms, and adds each Button and Link of the
 * answer to its own menu (c95e4d2cf `Uo`). Null where no mod can add rows.
 * Call the result in the event handler, before any await: it reads the selection and the target.
 */
export function useModMenu(): ((target: EventTarget) => ModMenuShow) | null {
  const thread = useModUiThread();
  const view = thread === null ? null : thread.view;
  const seq = useInstanceInvalidation(view, { component: "ContextMenu" });
  const hooked = useHookedFor(thread, "ContextMenu", seq);
  const render = useAtomCommand(modUiEnvironment.render, { reportFailure: false });
  const act = useAtomCommand(modUiEnvironment.act, { reportFailure: false });
  if (thread === null || hooked === false) return null;
  const { environmentId, threadId } = thread;
  return (target) => {
    const props = menuProps(target);
    const controller = new AbortController();
    const answer = render(
      {
        environmentId,
        input: {
          threadId,
          request: { component: "ContextMenu", instanceId: MENU_INSTANCE, props },
        },
      },
      { signal: controller.signal },
    ).then((result) => {
      if (result._tag !== "Success") return [];
      thread.hooked.note("ContextMenu", result.value.hooked, seq);
      return result.value.hooked
        ? modMenuPluginRows(result.value.tree).filter((entry) => entry.label.trim() !== "")
        : [];
    });
    const late = new Promise<ReadonlyArray<ModMenuPluginRow>>((resolve) =>
      window.setTimeout(() => resolve([]), MENU_WAIT_MS),
    );
    return async (items, show) => {
      const rows = await Promise.race([answer, late]);
      controller.abort();
      const picked = await show([
        ...items,
        ...rows.map((entry, index) => ({
          id: `plugin:${index}`,
          label: entry.label,
          ...(entry.detail === undefined ? {} : { detail: entry.detail }),
          ...(index === 0 && items.length > 0 ? { separatorBefore: true } : {}),
        })),
      ]);
      const own = items.find((item) => item.id === picked);
      if (own !== undefined) return own.id;
      const chosen =
        picked === null || !picked.startsWith("plugin:")
          ? undefined
          : rows[Number(picked.slice("plugin:".length))];
      if (chosen === undefined) return null;
      if ("href" in chosen.act) {
        void readLocalApi()?.shell.openExternal(chosen.act.href);
        return null;
      }
      notePress();
      void act({
        environmentId,
        input: { threadId, action: { subtype: "ui_press", ...chosen.act.press } },
      });
      return null;
    };
  };
}

/**
 * The props for a transcript row Desktop names to a mod's menu: right-click shows Copy and the
 * mods' rows. Without mod UI the browser's own menu shows.
 */
export function useModRowMenu(): (
  row: ModMenuRow,
  rowText: string,
) => {
  readonly [ROW_COMPONENT]?: string;
  readonly [ROW_ID]?: string;
  readonly onContextMenu?: (event: MouseEvent) => void;
} {
  const open = useModMenu();
  const m = useMessages();
  if (open === null) return () => ({});
  return (row, rowText) => ({
    [ROW_COMPONENT]: row.component,
    [ROW_ID]: row.requestId,
    onContextMenu: (event) => {
      const api = readLocalApi();
      if (api === undefined || event.defaultPrevented) return;
      event.preventDefault();
      const selection = window.getSelection()?.toString();
      const copyText = selection === undefined || selection.trim() === "" ? rowText : selection;
      const position = { x: event.clientX, y: event.clientY };
      void open(event.target)([{ id: "copy", label: m(msg("Copy")) }], (items) =>
        api.contextMenu.show(items, position),
      ).then((picked) => {
        if (picked === "copy") void navigator.clipboard.writeText(copyText);
      });
    },
  });
}
