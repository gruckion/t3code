/*
 * The web engine's tree drawing (apps/web/src/claudeMods/engine/render.ts, from Claude Desktop
 * 7.37095.0) in native views: Box is a flex view, Text nests as text, and each control sends
 * its press, input or choice back to the mod. A tap on a keyed Box stands in for the pointer
 * resting on it, so what a mod shows on hover is one tap away on a touch screen.
 */
import type {
  ModUiButtonNode,
  ModUiClientNode,
  ModUiCodeNode,
  ModUiImageNode,
  ModUiInputNode,
  ModUiMarkdownNode,
  ModUiNode,
  ModUiProgressNode,
  ModUiSelectNode,
  ModUiStyleProps,
  ModUiSvgNode,
  ModUiTaggedNode,
} from "@t3tools/contracts/modUi";
import { safeModHref } from "@t3tools/client-runtime/state/mod-ui-tree";
import * as Haptics from "expo-haptics";
import { createContext, type ReactNode, use, useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type TextStyle,
  type ViewStyle,
} from "react-native";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { Menu } from "../../components/ui/Menu";
import { tryOpenWebLink } from "../../lib/openExternalUrl";
import { SelectableMarkdownText } from "../../native/SelectableMarkdownText";
import { useMarkdownPreviewStyles } from "../files/FileMarkdownPreview";
import { rgbaPngDataUrl } from "./modImage";
import {
  boxStyle,
  colorOf,
  dimInk,
  isRowBox,
  MOD_CELL,
  MOD_CONTROL_HEIGHT,
  MOD_MONO_CELL,
  MOD_RADIUS,
  MOD_ROW,
  MOD_TYPE,
  type ModTokens,
  mixAlpha,
  textStyle,
  textWrap,
} from "./modStyles";
import { ModShader } from "./ModShader";
import { ModSvg } from "./ModSvg";

/** A mod tree has no ids: the CLI redraws it whole, so a child is its place among siblings. */
const slotKey = (index: number) => `slot:${index}`;

export interface ModElementAddress {
  readonly plugin: string;
  readonly handle: number;
  readonly key: string;
}

export interface ModTreeHandlers {
  readonly press: (address: ModElementAddress & { readonly href?: string }) => void;
  readonly input: (
    address: ModElementAddress & { readonly kind: "change" | "submit"; readonly value: string },
  ) => void;
  readonly select: (address: ModElementAddress & { readonly value: string }) => void;
}

interface DrawContext {
  readonly tokens: ModTokens;
  readonly handlers: ModTreeHandlers;
  readonly reduceMotion: boolean;
  /** What fills an engine slot: the app's own row at an override site, else nothing. */
  readonly engine: (ref: number) => ReactNode;
  /** A keyed Box above is "hovered" (tapped): its hover props, and its children's, apply. */
  readonly isHovered: boolean;
  /** The column width of the nearest mono grid, else the body font's. */
  readonly cell: number;
  /** Draws a `Client` element; only a surface that knows its own address can. */
  readonly drawClient: (node: ModUiClientNode, cell: number) => ReactNode;
}

const DrawContext = createContext<DrawContext | null>(null);
function useDraw(): DrawContext {
  const context = use(DrawContext);
  if (context === null) throw new Error("A mod element drew outside ModTree.");
  return context;
}

const BOX_DRAWING = /[─-▟]/u;
const SPACED_COLUMNS = /\S( {2,})(?=\S)/gu;
const ASCII_RULE = /[-=_~]{3,}|[-=]{2,}>|<[-=]{2,}/u;
/** A line that reads as a grid or ASCII art wants the mono face. */
function isGridLine(text: string): boolean {
  if (BOX_DRAWING.test(text) || ASCII_RULE.test(text)) return true;
  const runs = [...text.matchAll(SPACED_COLUMNS)].map((match) => match[1]?.length ?? 0);
  return runs.length >= 2 || runs.some((run) => run >= 3);
}
const plainText = (node: ModUiTaggedNode) => {
  const children = node.children ?? [];
  return children.every((child) => typeof child === "string") ? children.join("") : undefined;
};
const unwrappedText = (node: ModUiNode) => {
  if (typeof node === "string" || node.type !== "Text") return undefined;
  const wrap = node.props?.wrap;
  return wrap === undefined || wrap === "wrap" ? undefined : plainText(node);
};
/** In a column, a run of one-line Texts that holds a grid line all switch to mono together. */
function gridLinesOf(node: ModUiTaggedNode): ReadonlySet<ModUiNode> {
  const direction = node.props?.flexDirection;
  const lines = new Set<ModUiNode>();
  if (direction !== "column" && direction !== "column-reverse") return lines;
  let run: Array<ModUiNode> = [];
  let hasGrid = false;
  const flush = () => {
    if (hasGrid) for (const line of run) lines.add(line);
    run = [];
    hasGrid = false;
  };
  for (const child of node.children ?? []) {
    if (typeof child === "string" && child.trim() === "") continue;
    const text = unwrappedText(child);
    if (text === undefined) flush();
    else {
      run.push(child);
      hasGrid ||= isGridLine(text);
    }
  }
  flush();
  return lines;
}
const isMultilineGrid = (node: ModUiTaggedNode) => {
  const text = node.type === "Text" ? plainText(node) : undefined;
  return text !== undefined && text.includes("\n") && text.split("\n").some(isGridLine);
};

const isSvgNode = (node: ModUiNode): node is ModUiSvgNode =>
  typeof node !== "string" && node.type === "Svg";

const hasHover = (node: ModUiNode): boolean =>
  typeof node !== "string" &&
  (("hover" in node && node.hover !== undefined) ||
    ("children" in node && (node.children ?? []).some(hasHover)));

/** The props a node draws with: its own, with its hover props on top while hovered. */
const shownProps = (
  props: ModUiStyleProps | undefined,
  hover: ModUiStyleProps | undefined,
  isHovered: boolean,
): ModUiStyleProps => (isHovered && hover !== undefined ? { ...props, ...hover } : (props ?? {}));

function baseText(tokens: ModTokens): TextStyle {
  return {
    color: tokens.textPrimary,
    fontFamily: tokens.fonts.regular,
    fontSize: MOD_TYPE.body.fontSize,
    lineHeight: MOD_TYPE.body.lineHeight,
  };
}

/** A node in running text: strings, Text and Link nest; anything else sits inline. */
function InlineNode(props: { readonly node: ModUiNode; readonly mono: boolean }) {
  const { node } = props;
  const draw = useDraw();
  if (typeof node === "string") return node;
  if (node.type === "Text") {
    const shown = shownProps(node.props, node.hover, draw.isHovered);
    return (
      <Text
        style={[
          textStyle(shown, draw.tokens),
          props.mono ? { fontFamily: draw.tokens.mono } : null,
        ]}
      >
        {(node.children ?? []).map((child, index) => (
          <InlineNode key={slotKey(index)} node={child} mono={props.mono} />
        ))}
      </Text>
    );
  }
  if (node.type === "Link") return <LinkText node={node} />;
  if (node.type === "fragment") {
    return (node.children ?? []).map((child, index) => (
      <InlineNode key={slotKey(index)} node={child} mono={props.mono} />
    ));
  }
  return (
    <View style={{ alignSelf: "center" }}>
      <ModNode node={node} />
    </View>
  );
}

function LinkText(props: { readonly node: Extract<ModUiNode, { type: "Link" }> }) {
  const { node } = props;
  const draw = useDraw();
  const href = safeModHref(node.props.href);
  const children = node.children ?? [];
  const words =
    children.length === 0
      ? (node.props.label ?? node.props.href)
      : children.map((child, index) =>
          typeof child === "string" || child.type === "Text" ? (
            <InlineNode key={slotKey(index)} node={child} mono={false} />
          ) : null,
        );
  if (href === null) return <Text>{words}</Text>;
  return (
    <Text
      accessibilityRole="link"
      style={{ color: draw.tokens.textAccent }}
      onPress={() => void tryOpenWebLink(href)}
    >
      {words}
    </Text>
  );
}

const SHORT_LABEL = 24;
const isShortLabel = (node: ModUiTaggedNode) => {
  const children = node.children ?? [];
  return (
    children.every((child) => typeof child === "string") && children.join("").length <= SHORT_LABEL
  );
};

function TextNode(props: { readonly node: ModUiTaggedNode; readonly isGrid: boolean }) {
  const { node } = props;
  const draw = useDraw();
  const shown = shownProps(node.props, node.hover, draw.isHovered);
  const mono = props.isGrid || isMultilineGrid(node);
  const [isExpanded, setExpanded] = useState(false);
  const cut = textWrap(shown);
  const isCut = cut.numberOfLines !== undefined;
  const wrap = isExpanded ? {} : cut;
  return (
    <Text
      {...wrap}
      // Nothing stays cut on a phone: a long press shows a cut line whole, and another cuts it again.
      onLongPress={
        isCut
          ? () => {
              void Haptics.selectionAsync();
              setExpanded((expanded) => !expanded);
            }
          : undefined
      }
      style={[
        baseText(draw.tokens),
        draw.cell === MOD_MONO_CELL
          ? {
              fontFamily: draw.tokens.mono,
              fontSize: MOD_TYPE.code.fontSize,
              lineHeight: MOD_TYPE.code.lineHeight,
            }
          : null,
        // CSS never squeezes a word below its width; Yoga would, so a short label holds its size.
        { flexShrink: !isCut && isShortLabel(node) ? 0 : 1 },
        textStyle(shown, draw.tokens),
        mono ? { fontFamily: draw.tokens.mono } : null,
      ]}
    >
      {(node.children ?? []).map((child, index) => (
        <InlineNode key={slotKey(index)} node={child} mono={mono} />
      ))}
    </Text>
  );
}

function BoxNode(props: { readonly node: ModUiTaggedNode }) {
  const { node } = props;
  const draw = useDraw();
  const [isTapped, setTapped] = useState(false);
  const base = node.props ?? {};
  const isMono = base.mono === true || draw.cell === MOD_MONO_CELL;
  const cell = isMono ? MOD_MONO_CELL : MOD_CELL;
  const isKeyed = typeof base.key === "string" && base.key !== "";
  // A keyed Box is a hover anchor; only one whose tree changes on hover takes the tap.
  const anchorsHover = isKeyed && hasHover(node);
  const isHovered = anchorsHover ? isTapped : draw.isHovered;
  const shown = shownProps(base, node.hover, isHovered);
  const style = boxStyle(shown, draw.tokens, cell);
  const grid = gridLinesOf(node);
  const children = (node.children ?? []).map((child, index) =>
    typeof child === "string" ? (
      child === "" ? null : (
        <Text key={slotKey(index)} style={[baseText(draw.tokens), { flexShrink: 1 }]}>
          {child}
        </Text>
      )
    ) : child.type === "Text" ? (
      <TextNode key={slotKey(index)} node={child} isGrid={grid.has(child)} />
    ) : (
      <ModNode key={slotKey(index)} node={child} />
    ),
  );
  const inner: DrawContext =
    isHovered === draw.isHovered && cell === draw.cell ? draw : { ...draw, isHovered, cell };
  const rowAlign: ViewStyle | null =
    isRowBox(shown) && shown.alignItems === undefined ? { alignItems: "center" } : null;
  const body =
    shown.overflowX === "scroll" ? (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, flexShrink: 1, maxWidth: "100%" }}
        contentContainerStyle={[style, rowAlign, { flexShrink: 0 }]}
      >
        {children}
      </ScrollView>
    ) : anchorsHover ? (
      <Pressable
        style={[style, rowAlign]}
        onPress={() => setTapped((tapped) => !tapped)}
        onLongPress={() => {
          void Haptics.selectionAsync();
          setTapped((tapped) => !tapped);
        }}
        // A tap or a long press stands in for the mouse's hover; its buttons stay their own elements.
        accessible={false}
      >
        {children}
      </Pressable>
    ) : (
      <View style={[style, rowAlign]}>{children}</View>
    );
  return inner === draw ? body : <DrawContext value={inner}>{body}</DrawContext>;
}

// Plain buttons stack as 20pt rows (decision options, list toggles), so their slop stays
// inside the row; a lone symbol such as ▾ gets the full 44pt square.
const PLAIN_HIT_SLOP = { top: 4, bottom: 4, left: 8, right: 8 };
// A 20pt glyph keeps a 44pt target through its slop.
const GLYPH_HIT_SLOP = { top: 8, bottom: 8, left: 12, right: 12 };
// A one- or two-character symbol such as ▾ or ×: given a square touch area of its own.
const GLYPH = /^[^\p{L}\p{N}]{1,2}$/u;
// Terminal disclosure triangles are tiny in a proportional font; a phone draws its chevrons.
const CHEVRONS: Readonly<Record<string, AppSymbolName>> = {
  "▾": "chevron.down",
  "▼": "chevron.down",
  "▴": "chevron.up",
  "▲": "chevron.up",
  "▸": "chevron.right",
  "▶": "chevron.right",
  "◂": "chevron.left",
  "◀": "chevron.left",
};

function ButtonNode(props: { readonly node: ModUiButtonNode; readonly onPress?: () => void }) {
  const { node } = props;
  const draw = useDraw();
  const { tokens } = draw;
  const { plain, dimColor, variant } = node.props;
  const isPrimary = variant === "primary" && plain !== true;
  const hoverInk =
    draw.isHovered && typeof node.hover?.color === "string"
      ? colorOf(node.hover.color, tokens)
      : null;
  const ink =
    hoverInk !== null
      ? hoverInk
      : isPrimary
        ? dimColor === true
          ? mixAlpha(tokens.onPrimary, 0.7)
          : tokens.onPrimary
        : dimColor === true
          ? dimInk(null, tokens)
          : tokens.textPrimary;
  const label = node.split === undefined ? node.props.label : node.split.label;
  const isGlyph = plain === true && GLYPH.test(label);
  const chevron = isGlyph && node.split === undefined ? CHEVRONS[label] : undefined;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={node.split === undefined ? label : `${label}, ${node.split.detail}`}
      hitSlop={isGlyph ? GLYPH_HIT_SLOP : plain === true ? PLAIN_HIT_SLOP : 6}
      onPress={() => {
        void Haptics.selectionAsync();
        if (props.onPress !== undefined) return props.onPress();
        draw.handlers.press({
          plugin: node.press.plugin,
          handle: node.press.handle,
          key: node.props.key,
        });
      }}
      style={({ pressed }) => [
        {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          alignSelf: "flex-start",
          gap: 6,
          flexShrink: 0,
          maxWidth: "100%",
        },
        plain === true
          ? {
              minWidth: isGlyph ? 20 : undefined,
              minHeight: isGlyph ? 28 : MOD_TYPE.body.lineHeight,
              paddingHorizontal: 6,
              borderRadius: MOD_RADIUS - 2,
              backgroundColor: pressed ? tokens.fillGhostPressed : "transparent",
            }
          : {
              height: MOD_CONTROL_HEIGHT,
              paddingHorizontal: 12,
              borderRadius: MOD_RADIUS,
              backgroundColor: isPrimary
                ? tokens.fillPrimary
                : pressed
                  ? tokens.fillSecondaryPressed
                  : tokens.fillSecondary,
              borderWidth: isPrimary ? 0 : 1,
              borderColor: tokens.fillSecondaryRing,
              opacity: isPrimary && pressed ? 0.85 : 1,
            },
      ]}
    >
      {chevron === undefined ? null : <SymbolView name={chevron} size={14} tintColor={ink} />}
      {chevron !== undefined ? null : (
        <Text
          numberOfLines={1}
          // A symbol never shows an ellipsis in place of itself.
          ellipsizeMode={isGlyph ? "clip" : "tail"}
          style={{
            color: ink,
            fontSize: MOD_TYPE.body.fontSize,
            lineHeight: MOD_TYPE.body.lineHeight,
            fontFamily: isPrimary ? tokens.fonts.medium : tokens.fonts.regular,
            fontWeight: isPrimary ? "500" : "400",
            flexShrink: 1,
          }}
        >
          {label}
        </Text>
      )}
      {node.split === undefined ? null : (
        <Text
          numberOfLines={1}
          style={{ color: tokens.textSecondary, fontSize: MOD_TYPE.body.fontSize, flexShrink: 2 }}
        >
          {node.split.detail}
        </Text>
      )}
    </Pressable>
  );
}

function InputNode(props: { readonly node: ModUiInputNode }) {
  const { node } = props;
  const draw = useDraw();
  const { tokens } = draw;
  const { key, label, placeholder, submitLabel, autoFocus } = node.props;
  const drawn = node.props.value;
  // What the person typed stays through redraws, unless the mod draws a new value.
  const [field, setField] = useState({ drawn, value: drawn ?? "" });
  if (field.drawn !== drawn) setField({ drawn, value: drawn ?? field.value });
  const lines = node.props.rows ?? 1;
  const address = { plugin: node.press.plugin, handle: node.press.handle, key };
  const submit = () => draw.handlers.input({ ...address, kind: "submit", value: field.value });
  const input = (
    <TextInput
      accessibilityLabel={label ?? (placeholder?.trim() || key)}
      value={field.value}
      placeholder={placeholder}
      placeholderTextColor={tokens.textMuted}
      autoFocus={autoFocus === true}
      autoCorrect={false}
      autoCapitalize="none"
      spellCheck={false}
      maxLength={16_384}
      multiline={lines > 1}
      numberOfLines={lines > 1 ? lines : undefined}
      returnKeyType={submitLabel === undefined ? "send" : "default"}
      submitBehavior={lines > 1 && submitLabel !== undefined ? "newline" : "blurAndSubmit"}
      onChangeText={(value) => {
        setField({ drawn, value });
        draw.handlers.input({ ...address, kind: "change", value });
      }}
      onSubmitEditing={submit}
      style={{
        flexGrow: 1,
        flexShrink: 1,
        minWidth: 96,
        minHeight:
          lines > 1 ? Math.min(lines, 12) * MOD_TYPE.body.lineHeight + 12 : MOD_CONTROL_HEIGHT,
        paddingHorizontal: 12,
        paddingVertical: lines > 1 ? 6 : 0,
        borderRadius: MOD_RADIUS,
        backgroundColor: tokens.fillField,
        borderWidth: 1,
        borderColor: tokens.fillFieldRing,
        color: tokens.textPrimary,
        fontFamily: tokens.fonts.regular,
        fontSize: MOD_TYPE.body.fontSize,
        textAlignVertical: lines > 1 ? "top" : "center",
      }}
    />
  );
  return (
    <View
      style={{
        flexDirection: lines > 1 ? "column" : "row",
        alignItems: lines > 1 ? "stretch" : "center",
        gap: 8,
        flexShrink: 1,
        flexGrow: 1,
        minWidth: 0,
      }}
    >
      {label === undefined ? null : (
        <Text style={{ color: tokens.textSecondary, fontSize: MOD_TYPE.footnote.fontSize }}>
          {label}
        </Text>
      )}
      {input}
      {submitLabel === undefined ? null : (
        <ButtonNode
          node={{
            type: "Button",
            props: { key: `${key}:submit`, label: submitLabel },
            press: node.press,
          }}
          onPress={submit}
        />
      )}
    </View>
  );
}

function SelectNode(props: { readonly node: ModUiSelectNode }) {
  const { node } = props;
  const draw = useDraw();
  const { tokens } = draw;
  const { key, label, options, value } = node.props;
  const [chosen, setChosen] = useState({ drawn: value, value });
  if (chosen.drawn !== value) setChosen({ drawn: value, value });
  const current = options.find((option) => option.value === chosen.value);
  const shown = current === undefined ? (chosen.value ?? "") : (current.label ?? current.value);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 }}>
      {label === undefined ? null : (
        <Text style={{ color: tokens.textSecondary, fontSize: MOD_TYPE.footnote.fontSize }}>
          {label}
        </Text>
      )}
      <Menu
        accessible
        accessibilityRole="button"
        accessibilityLabel={label ?? key}
        title={label ?? ""}
        actions={options.map((option) => ({
          id: option.value,
          title: option.label ?? option.value,
          state: option.value === chosen.value ? ("on" as const) : ("off" as const),
        }))}
        onPressAction={({ nativeEvent }) => {
          const picked = options.find((option) => option.value === nativeEvent.event);
          if (picked === undefined) return;
          void Haptics.selectionAsync();
          setChosen({ drawn: value, value: picked.value });
          draw.handlers.select({
            plugin: node.press.plugin,
            handle: node.press.handle,
            key,
            value: picked.value,
          });
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            height: MOD_CONTROL_HEIGHT,
            paddingHorizontal: 10,
            borderRadius: MOD_RADIUS,
            backgroundColor: tokens.fillField,
            borderWidth: 1,
            borderColor: tokens.fillFieldRing,
          }}
        >
          <Text
            numberOfLines={1}
            style={{ color: tokens.textPrimary, fontSize: MOD_TYPE.body.fontSize, flexShrink: 1 }}
          >
            {shown}
          </Text>
          <SymbolView name="chevron.down" size={11} tintColor={tokens.textSecondary} />
        </View>
      </Menu>
    </View>
  );
}

function CodeNode(props: { readonly node: ModUiCodeNode }) {
  const { node } = props;
  const { tokens } = useDraw();
  const { source, format, wrap, startLine } = node.props;
  const lines = source.replace(/\n$/, "").split("\n");
  const width = String((startLine ?? 1) + lines.length - 1).length;
  const body = (
    <Text
      selectable
      style={{
        fontFamily: tokens.mono,
        fontSize: MOD_TYPE.code.fontSize,
        lineHeight: MOD_TYPE.code.lineHeight,
        color: tokens.textPrimary,
      }}
    >
      {lines.map((line, index) => {
        const tint =
          format === "diff"
            ? line.startsWith("+")
              ? { color: tokens.gitAdded, backgroundColor: tokens.bgGitAdded }
              : line.startsWith("-")
                ? { color: tokens.gitRemoved, backgroundColor: tokens.bgGitRemoved }
                : null
            : null;
        return (
          <Text key={slotKey(index)} style={tint}>
            {startLine === undefined ? null : (
              <Text style={{ color: tokens.textMuted }}>
                {`${String(startLine + index).padStart(width)}  `}
              </Text>
            )}
            {line}
            {index < lines.length - 1 ? "\n" : ""}
          </Text>
        );
      })}
    </Text>
  );
  return (
    <View
      style={{
        backgroundColor: tokens.codeBackground,
        borderRadius: MOD_RADIUS,
        paddingVertical: 8,
        paddingHorizontal: wrap === "wrap" ? 10 : 0,
        alignSelf: "stretch",
        flexShrink: 1,
      }}
    >
      {node.props.path === undefined ? null : (
        <Text
          numberOfLines={1}
          ellipsizeMode="head"
          style={{
            color: tokens.textSecondary,
            fontSize: MOD_TYPE.caption.fontSize,
            paddingHorizontal: 10,
            paddingBottom: 4,
          }}
        >
          {node.props.path}
        </Text>
      )}
      {wrap === "wrap" ? (
        body
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 10 }}
        >
          {body}
        </ScrollView>
      )}
    </View>
  );
}

function MarkdownNode(props: { readonly node: ModUiMarkdownNode }) {
  const { node } = props;
  const draw = useDraw();
  const { nativeTextStyle } = useMarkdownPreviewStyles();
  const pressable = new Set(node.props.pressableLinks ?? []);
  return (
    <View style={{ opacity: node.props.dimColor === true ? 0.6 : 1, flexShrink: 1, minWidth: 0 }}>
      <SelectableMarkdownText
        markdown={node.props.text}
        textStyle={{
          ...nativeTextStyle,
          fontSize: MOD_TYPE.body.fontSize,
          lineHeight: MOD_TYPE.body.lineHeight,
          color: draw.tokens.textPrimary,
          linkColor: draw.tokens.textAccent,
        }}
        onLinkPress={(href) => {
          const press = node.press;
          if (press !== undefined && pressable.has(href)) {
            draw.handlers.press({
              plugin: press.plugin,
              handle: press.handle,
              key: node.props.key ?? "",
              href,
            });
            return;
          }
          void tryOpenWebLink(href);
        }}
      />
    </View>
  );
}

function ProgressNode(props: { readonly node: ModUiProgressNode }) {
  const { label, value, max, valueText, color } = props.node.props;
  const { tokens } = useDraw();
  const end = max === undefined ? 1 : max;
  const fraction =
    value === undefined || !Number.isFinite(value) || !Number.isFinite(end) || end <= 0
      ? undefined
      : Math.min(1, Math.max(0, value / end));
  const figure = valueText ?? (fraction === undefined ? "" : `${Math.round(fraction * 100)}%`);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={
        fraction === undefined
          ? { text: valueText }
          : { min: 0, max: 100, now: Math.round(fraction * 100), text: valueText }
      }
      style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 6 }}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
        <Text
          numberOfLines={1}
          style={{
            flexShrink: 1,
            color: tokens.textPrimary,
            fontSize: MOD_TYPE.footnote.fontSize,
            lineHeight: MOD_TYPE.footnote.lineHeight,
          }}
        >
          {label}
        </Text>
        <Text
          style={{
            color: tokens.textSecondary,
            fontSize: MOD_TYPE.footnote.fontSize,
            lineHeight: MOD_TYPE.footnote.lineHeight,
            fontVariant: ["tabular-nums"],
          }}
        >
          {figure}
        </Text>
      </View>
      <View
        style={{
          height: 6,
          borderRadius: 999,
          overflow: "hidden",
          backgroundColor: tokens.fillSecondary,
        }}
      >
        <View
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: 0,
            borderRadius: 999,
            width: `${(fraction === undefined ? 0.35 : fraction) * 100}%`,
            backgroundColor:
              color === undefined
                ? tokens.fillAccent
                : (colorOf(color, tokens) ?? tokens.fillAccent),
          }}
        />
      </View>
    </View>
  );
}

function ImageNode(props: { readonly node: ModUiImageNode }) {
  const { source, columns, rows, alt } = props.node.props;
  const { tokens } = useDraw();
  const box = { width: columns * MOD_CELL, height: rows * MOD_ROW };
  const uri =
    source.png !== undefined
      ? `data:image/png;base64,${source.png}`
      : source.rgba !== undefined && source.width !== undefined && source.height !== undefined
        ? rgbaPngDataUrl(source.rgba, source.width, source.height)
        : null;
  if (uri === null) {
    return (
      <View style={[box, { alignItems: "center", justifyContent: "center" }]}>
        <Text accessibilityRole="image" style={{ color: tokens.textSecondary }}>
          {alt}
        </Text>
      </View>
    );
  }
  return (
    <Image
      accessibilityLabel={alt}
      source={{ uri }}
      resizeMode="contain"
      style={[box, { maxWidth: "100%" }]}
    />
  );
}

/** One mod element, outside running text. */
function ModNode(props: { readonly node: ModUiNode }) {
  const { node } = props;
  const draw = useDraw();
  if (typeof node === "string") {
    return node === "" ? null : <Text style={baseText(draw.tokens)}>{node}</Text>;
  }
  switch (node.type) {
    case "Box":
      return <BoxNode node={node} />;
    case "Text":
      return <TextNode node={node} isGrid={false} />;
    case "engine":
      return draw.engine(node.ref);
    case "Button":
      return <ButtonNode node={node} />;
    case "Input":
      return <InputNode node={node} />;
    case "Select":
      return <SelectNode node={node} />;
    case "Link":
      return (
        <Text style={baseText(draw.tokens)}>
          <LinkText node={node} />
        </Text>
      );
    case "Code":
      return <CodeNode node={node} />;
    case "Markdown":
      return <MarkdownNode node={node} />;
    case "Svg":
      return <ModSvg svg={node.props} reduceMotion={draw.reduceMotion} />;
    case "Progress":
      return <ProgressNode node={node} />;
    case "Image":
      return <ImageNode node={node} />;
    case "Client":
      return draw.drawClient(node, draw.cell);
    case "fragment": {
      const children = node.children ?? [];
      const svg = node.shader === undefined ? undefined : children.find(isSvgNode);
      if (node.shader !== undefined && svg !== undefined) {
        return <ModShader shader={node.shader} svg={svg.props} reduceMotion={draw.reduceMotion} />;
      }
      return children.map((child, index) => <ModNode key={slotKey(index)} node={child} />);
    }
  }
}

export interface ModTreeProps {
  readonly tree: ModUiNode;
  readonly tokens: ModTokens;
  readonly handlers: ModTreeHandlers;
  readonly reduceMotion: boolean;
  readonly engine?: (ref: number) => ReactNode;
  readonly drawClient?: (node: ModUiClientNode, cell: number) => ReactNode;
}

const noEngine = () => null;
const noClient = () => null;

/** A mod's tree in native views. */
export function ModTree(props: ModTreeProps) {
  return (
    <DrawContext
      value={{
        tokens: props.tokens,
        handlers: props.handlers,
        reduceMotion: props.reduceMotion,
        engine: props.engine ?? noEngine,
        isHovered: false,
        cell: MOD_CELL,
        drawClient: props.drawClient ?? noClient,
      }}
    >
      <ModNode node={props.tree} />
    </DrawContext>
  );
}
