import type { ModUiNode } from "@t3tools/contracts/modUi";

type MenuAct =
  | { readonly press: { readonly plugin: string; readonly handle: number; readonly key: string } }
  | { readonly href: string };
export interface ModMenuPluginRow {
  readonly label: string;
  readonly detail?: string;
  readonly act: MenuAct;
}

const wordsOf = (node: ModUiNode): string => {
  if (typeof node === "string") return node;
  return "children" in node && node.children !== undefined
    ? node.children.map(wordsOf).join("")
    : "";
};
const safeHref = (href: string): string | null => {
  try {
    const url = new URL(href);
    return (url.protocol === "https:" || url.protocol === "http:") &&
      url.username === "" &&
      url.password === ""
      ? url.href
      : null;
  } catch {
    return null;
  }
};
/** The rows a mod's tree adds: each Button and Link in it (Desktop's `zo`, `Bo`). */
export function modMenuPluginRows(node: ModUiNode): ReadonlyArray<ModMenuPluginRow> {
  if (typeof node === "string") return [];
  if (node.type === "Button")
    return [
      {
        label: node.split === undefined ? node.props.label : node.split.label,
        ...(node.split === undefined ? {} : { detail: node.split.detail }),
        act: {
          press: { plugin: node.press.plugin, handle: node.press.handle, key: node.props.key },
        },
      },
    ];
  if (node.type === "Link") {
    const href = safeHref(node.props.href);
    if (href === null) return [];
    const label = wordsOf(node).trim();
    return [{ label: label === "" ? href : label, act: { href } }];
  }
  return "children" in node && node.children !== undefined
    ? node.children.flatMap(modMenuPluginRows)
    : [];
}
