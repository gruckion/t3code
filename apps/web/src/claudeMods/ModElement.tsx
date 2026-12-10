import { createContext, useContext, useState, type CSSProperties, type ReactNode } from "react";

import type { RenderElement, RenderNode } from "./claudeCodeElements";
import type { ModRuntime } from "./modRuntime";

/**
 * Draws a mod's `ui.render` tree as Claude Code Desktop does: Box is a flex box (a row unless
 * it says otherwise) whose sizes, offsets and spacing count in character cells, Text a span,
 * Button a native button whose press runs the mod's `onPress`, and Svg the markup as an image,
 * or in a script-less sandboxed frame when it is interactive.
 */

type Props = Readonly<Record<string, string | number | boolean>>;

// A cell: one column is the width of "0", one row a line.
const STEPS: Readonly<Record<string, string>> = {
  xs: "2px",
  sm: "4px",
  md: "8px",
  lg: "12px",
  xl: "16px",
};
const across = (value: string | number | boolean | undefined) =>
  typeof value === "number" ? `${value}ch` : typeof value === "string" ? (STEPS[value] ?? value) : undefined;
const down = (value: string | number | boolean | undefined) =>
  typeof value === "number" ? `${value}lh` : typeof value === "string" ? (STEPS[value] ?? value) : undefined;

// Claude Code's theme keys in T3's palette; any other colour is CSS as written.
const THEME: Readonly<Record<string, string>> = {
  text: "var(--color-foreground)",
  inverseText: "var(--color-background)",
  inactive: "var(--color-muted-foreground)",
  subtle: "var(--color-muted-foreground)",
  suggestion: "var(--color-info)",
  success: "var(--color-success)",
  error: "var(--color-destructive)",
  warning: "var(--color-warning)",
  claude: "#d97757",
  permission: "var(--color-info)",
  planMode: "var(--color-info)",
  autoAccept: "var(--color-success)",
};
const color = (value: string | number | boolean | undefined) =>
  typeof value === "string" ? (THEME[value] ?? value) : undefined;

const BORDER: Readonly<Record<string, string>> = { round: "8px", single: "2px", bold: "2px" };

function boxStyle(props: Props): CSSProperties {
  const style: CSSProperties = {
    display: props.display === "none" ? "none" : "flex",
    flexDirection: props.flexDirection === "column" ? "column" : props.flexDirection === "row-reverse" ? "row-reverse" : props.flexDirection === "column-reverse" ? "column-reverse" : "row",
    position: props.position === "absolute" ? "absolute" : "relative",
    minWidth: 0,
  };
  const set = (name: keyof CSSProperties & string, value: string | undefined) => {
    if (value !== undefined) Reflect.set(style, name, value);
  };
  set("flexGrow", typeof props.flexGrow === "number" ? String(props.flexGrow) : undefined);
  set("flexShrink", typeof props.flexShrink === "number" ? String(props.flexShrink) : undefined);
  set("flexWrap", typeof props.flexWrap === "string" ? props.flexWrap : undefined);
  set("alignItems", typeof props.alignItems === "string" ? props.alignItems : undefined);
  set("alignSelf", typeof props.alignSelf === "string" ? props.alignSelf : undefined);
  set("justifyContent", typeof props.justifyContent === "string" ? props.justifyContent : undefined);
  set("columnGap", across(props.columnGap ?? props.gap));
  set("rowGap", down(props.rowGap ?? props.gap));
  set("width", across(props.width));
  set("minWidth", across(props.minWidth) ?? "0");
  set("height", down(props.height));
  set("minHeight", down(props.minHeight));
  set("top", down(props.top));
  set("bottom", down(props.bottom));
  set("left", across(props.left));
  set("right", across(props.right));
  set("marginTop", down(props.marginTop ?? props.marginY ?? props.margin));
  set("marginBottom", down(props.marginBottom ?? props.marginY ?? props.margin));
  set("marginLeft", across(props.marginLeft ?? props.marginX ?? props.margin));
  set("marginRight", across(props.marginRight ?? props.marginX ?? props.margin));
  set("paddingTop", down(props.paddingTop ?? props.paddingY ?? props.padding));
  set("paddingBottom", down(props.paddingBottom ?? props.paddingY ?? props.padding));
  set("paddingLeft", across(props.paddingLeft ?? props.paddingX ?? props.padding));
  set("paddingRight", across(props.paddingRight ?? props.paddingX ?? props.padding));
  set("backgroundColor", color(props.backgroundColor));
  set("overflow", props.overflow === "hidden" ? "hidden" : undefined);
  if (typeof props.borderStyle === "string") {
    style.border = `1px solid ${color(props.borderColor) ?? "var(--color-border)"}`;
    style.borderRadius = BORDER[props.borderStyle] ?? "4px";
    if (props.borderDimColor === true) style.opacity = 0.7;
  }
  return style;
}

function textStyle(props: Props): CSSProperties {
  const style: CSSProperties = { minWidth: 0 };
  const tint = color(props.color);
  if (tint !== undefined) style.color = tint;
  else if (props.dimColor === true) style.color = "var(--color-muted-foreground)";
  if (props.backgroundColor !== undefined) style.backgroundColor = color(props.backgroundColor);
  if (props.bold === true || props.weight === "bold") style.fontWeight = 700;
  else if (props.weight === "semibold") style.fontWeight = 600;
  else if (props.weight === "medium") style.fontWeight = 500;
  if (props.italic === true) style.fontStyle = "italic";
  if (props.underline === true) style.textDecoration = "underline";
  if (props.strikethrough === true) style.textDecoration = "line-through";
  if (props.mono === true) style.fontFamily = "var(--font-mono)";
  if (props.tabular === true) style.fontVariantNumeric = "tabular-nums";
  if (typeof props.wrap === "string" && props.wrap !== "wrap") {
    style.overflow = "hidden";
    style.whiteSpace = "nowrap";
    style.textOverflow = props.wrap === "clip" ? "clip" : "ellipsis";
  } else {
    style.whiteSpace = "pre-wrap";
  }
  return style;
}

// Whether the pointer is over the nearest keyed Box: what its `hover` styles answer to.
const HoverScope = createContext(false);

const svgUrl = (source: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
// The frame's document holds the markup alone, edge to edge, over what is behind it.
const frameDocument = (source: string) =>
  `<!doctype html><style>html,body{margin:0;background:transparent;overflow:hidden}</style>${source}`;

function ModBox({
  element,
  runtime,
}: {
  readonly element: Extract<RenderElement, { type: "Box" }>;
  readonly runtime: ModRuntime;
}) {
  const props = element.props ?? {};
  const isScope = typeof props.key === "string";
  const [isOver, setIsOver] = useState(false);
  const isHovered = useContext(HoverScope);
  const lit = isScope ? isOver : isHovered;
  const style = boxStyle(props);
  if (lit && element.hover?.display === "flex") style.display = "flex";
  if (lit && element.hover?.backgroundColor !== undefined) {
    style.backgroundColor = color(element.hover.backgroundColor);
  }
  const box = (
    <div
      style={style}
      {...(isScope
        ? { onPointerEnter: () => setIsOver(true), onPointerLeave: () => setIsOver(false) }
        : {})}
    >
      <ModNodes nodes={element.children ?? []} runtime={runtime} />
    </div>
  );
  return isScope ? <HoverScope value={isOver}>{box}</HoverScope> : box;
}

function ModText({ element }: { readonly element: Extract<RenderElement, { type: "Text" }> }) {
  const isHovered = useContext(HoverScope);
  const style = textStyle(element.props ?? {});
  if (isHovered && element.hover?.color !== undefined) style.color = color(element.hover.color);
  return (
    <span style={style}>
      {(element.children ?? []).map((child, index) =>
        typeof child === "string" ? child : child.type === "Text" ? <ModText key={index} element={child} /> : null,
      )}
    </span>
  );
}

function ModNode({ node, runtime }: { readonly node: RenderNode; readonly runtime: ModRuntime }): ReactNode {
  if (typeof node === "string") return <span style={{ whiteSpace: "pre-wrap" }}>{node}</span>;
  switch (node.type) {
    case "Box":
      return <ModBox element={node} runtime={runtime} />;
    case "Text":
      return <ModText element={node} />;
    case "Button": {
      const children = node.children ?? [];
      const isDim = node.props.dimColor === true;
      return (
        <button
          type="button"
          aria-label={node.props.label}
          onClick={() => void runtime.press(node.press.handle)}
          className={
            node.props.plain === true
              ? `inline-flex shrink-0 cursor-pointer items-center justify-center rounded-sm px-1 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${isDim ? "text-muted-foreground" : "text-foreground"}`
              : "inline-flex shrink-0 cursor-pointer items-center rounded-md border border-border px-2 py-0.5 hover:bg-accent"
          }
        >
          {children.length > 0 ? <ModNodes nodes={children} runtime={runtime} /> : node.props.label}
        </button>
      );
    }
    case "Link":
      return (
        <a href={node.props.href} target="_blank" rel="noreferrer" className="underline">
          {node.children !== undefined && node.children.length > 0 ? (
            <ModNodes nodes={node.children} runtime={runtime} />
          ) : (
            (node.props.label ?? node.props.href)
          )}
        </a>
      );
    case "Svg": {
      const { source, alt, width, height, isInteractive } = node.props;
      const size: CSSProperties = { display: "block", flexShrink: 0, width, height, border: 0 };
      return isInteractive === true ? (
        <iframe title={alt} sandbox="" srcDoc={frameDocument(source)} width={width} height={height} style={{ ...size, background: "transparent" }} />
      ) : (
        <img src={svgUrl(source)} alt={alt} width={width} height={height} draggable={false} style={size} />
      );
    }
    default:
      return null;
  }
}

export function ModNodes({
  nodes,
  runtime,
}: {
  readonly nodes: ReadonlyArray<RenderNode>;
  readonly runtime: ModRuntime;
}) {
  return nodes.map((node, index) => (
    <ModNode
      key={typeof node !== "string" && node.type === "Box" && typeof node.props?.key === "string" ? node.props.key : index}
      node={node}
      runtime={runtime}
    />
  ));
}
