import type { ModUiNode, ModUiRenderAnswer, ModUiSvgNode } from "@t3tools/contracts/modUi";
import { useEffect, useEffectEvent, useId, useLayoutEffect, useState } from "react";

import { setModColorScheme, useTheme } from "~/hooks/useTheme";
import { setModCodeTheme } from "~/lib/diffRendering";
import { modUiEnvironment } from "~/state/modUi";
import { useAtomCommand } from "~/state/use-atom-command";

import { type ModUiThread, useInstanceInvalidation } from "../ModUiThread";
import frostCss from "../backdrop/frost.css?inline";
import { ModBackdropLayer } from "../backdrop/ModBackdropLayer";
import { parseStillGround, type StillGround } from "./desktopGround.js";
import {
  type ModPalette,
  paletteTable,
  parseModPalette,
  restoreModPalette,
  warnRefusedPalette,
} from "./desktopPalette.js";
import { parseThemeSound, type ThemeSound } from "./desktopSound.js";
import {
  parseThemeStyle,
  type ThemeStyleVariables,
  themeStyleVariables,
  tiltMessages,
} from "./desktopThemeStyle.js";
import glassCss from "./glass.css?inline";
import { type MessageColors, paletteDocumentCss, paletteShadowCss } from "./modPaletteCss";
import modPaletteCss from "./modPalette.css?inline";
import { ModThemeSound } from "./ModThemeSound";
import themeStyleCss from "./themeStyle.css?inline";
import { paletteShadowSheet, themeSoundNow, themeStyleOn } from "./themeState";
import { useThemeFonts } from "./useThemeFonts";

type Mode = "light" | "dark";
type Props = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Props =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Desktop keeps the last mod palette here (`appearance:mod-palette`) and paints it at launch. */
const STORED_PALETTE = "appearance:mod-palette";
const HASH = /^[0-9a-f]{64}$/;
const HEX = /^#[0-9a-f]{6}$/i;
const MESSAGE_COLORS = [
  "bg-user-message",
  "bg-assistant-message",
  "text-user-message",
  "text-assistant-message",
];

/** Desktop's `Tb ?? wb`: the mode a theme asks for, or the one mode its colors cover. */
function themeMode(props: Props): Mode | undefined {
  const asked = props.overrideColorScheme;
  if (asked === "light" || asked === "dark") return asked;
  const inputs = isRecord(props.colors) ? props.colors.inputs : undefined;
  if (!isRecord(inputs) || isRecord(inputs.light) === isRecord(inputs.dark)) return undefined;
  return isRecord(inputs.light) ? "light" : "dark";
}

/** Desktop's `Db`: no colors when the asked mode and the colors' one mode disagree. */
function themeColors(props: Props): unknown {
  const asked = props.overrideColorScheme;
  const askedMode = asked === "light" || asked === "dark" ? asked : undefined;
  const inputs = isRecord(props.colors) ? props.colors.inputs : undefined;
  const onlyMode =
    !isRecord(inputs) || isRecord(inputs.light) === isRecord(inputs.dark)
      ? undefined
      : isRecord(inputs.light)
        ? "light"
        : "dark";
  return askedMode !== undefined && onlyMode !== undefined && askedMode !== onlyMode
    ? undefined
    : props.colors;
}

/** Desktop's `gn`: the message colors a parsed palette's inputs give for `mode`. */
function messageColorsOf(colors: unknown, palette: ModPalette | null, mode: Mode) {
  const inputs = isRecord(colors) && isRecord(colors.inputs) ? colors.inputs[mode] : undefined;
  if (palette === null || !isRecord(inputs)) return {};
  return Object.fromEntries(
    MESSAGE_COLORS.flatMap((name) => {
      const value = inputs[name];
      return typeof value === "string" && HEX.test(value) ? [[name, value]] : [];
    }),
  );
}

interface Glass {
  readonly blur: number;
  readonly opacity: number;
  readonly tint?: string;
}
const TINT =
  /^(?:#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|(?:rgb|hsl)a?\([0-9.,%/ deg]{1,59}\))$/;
const opaque = (tint: string) => `rgb(from ${tint} r g b / 1)`;
/** Desktop's `Ei` glass: blur 0 to 64, opacity 0 to 1, and a tint the page can paint opaque. */
function glassOf(value: unknown): Glass | null {
  if (!isRecord(value)) return null;
  const { blur, opacity, tint } = value;
  if (typeof blur !== "number" || blur < 0 || blur > 64) return null;
  if (typeof opacity !== "number" || opacity < 0 || opacity > 1) return null;
  const isTint =
    typeof tint === "string" &&
    tint.length <= 64 &&
    TINT.test(tint) &&
    CSS.supports("color", opaque(tint));
  return isTint ? { blur, opacity, tint } : { blur, opacity };
}

/** Desktop's `Ri`: a tint suits light mode when light enough, dark mode when dark enough. */
function suitsMode(tint: string, mode: Mode): boolean {
  const probe = document.createElement("span");
  probe.style.color = tint;
  const channels = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(probe.style.color);
  if (channels === null) return false;
  const linear = (channel: string | undefined) => {
    const value = Number(channel) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance =
    0.2126 * linear(channels[1]) + 0.7152 * linear(channels[2]) + 0.0722 * linear(channels[3]);
  return mode === "light" ? luminance >= 0.179 : luminance <= 0.179;
}

/** The Svg a backdrop tree is, through boxes of one child (Desktop's `Wi`). */
function loneSvg(tree: ModUiNode): ModUiSvgNode["props"] | null {
  let node = tree;
  while (typeof node !== "string" && node.type === "Box") {
    const only = node.children?.length === 1 ? node.children[0] : undefined;
    if (only === undefined || typeof only === "string") return null;
    node = only;
  }
  return typeof node !== "string" && node.type === "Svg" ? node.props : null;
}

/** A backdrop's Shader and the Svg it plays over. */
function shaderOf(tree: ModUiNode) {
  if (typeof tree === "string" || tree.type !== "fragment" || tree.shader === undefined)
    return null;
  const svg = tree.children?.find(
    (child): child is ModUiSvgNode => typeof child !== "string" && child.type === "Svg",
  );
  return svg === undefined ? null : { shader: tree.shader, svg: svg.props };
}

/** Desktop's `plugin/scene` name for a backdrop's props (`Ei`), or null when they hold none. */
function sceneNameOf(props: Props): string | null {
  const { plugin, scene } = props;
  return typeof plugin === "string" &&
    plugin.length >= 1 &&
    plugin.length <= 256 &&
    typeof scene === "string" &&
    /^[A-Za-z0-9_-]{1,64}$/.test(scene)
    ? `${plugin}/${scene}`
    : null;
}

/** Answers for `style:` and `sound:` instances, kept by hash as Desktop keeps 16. */
const byHash = new Map<string, ModUiRenderAnswer>();

/** Asks the CLI for one `Theme` instance and asks again when the mod invalidates it. */
function useThemeAnswer(thread: ModUiThread, instanceId: string | null): ModUiRenderAnswer | null {
  const render = useAtomCommand(modUiEnvironment.render, { reportFailure: false });
  const invalidation = useInstanceInvalidation(
    thread.view,
    instanceId === null ? null : { component: "Theme", instanceId },
  );
  const isByHash = instanceId !== null && instanceId.includes(":");
  const known = isByHash ? byHash.get(instanceId) : undefined;
  const [answer, setAnswer] = useState<{
    readonly instanceId: string;
    readonly value: ModUiRenderAnswer;
  } | null>(null);
  const key = JSON.stringify([thread.environmentId, thread.threadId, instanceId, invalidation]);
  const ask = useEffectEvent((_key: string, signal: AbortSignal) => {
    if (instanceId === null || known !== undefined) return;
    void render(
      {
        environmentId: thread.environmentId,
        input: {
          threadId: thread.threadId,
          request: { component: "Theme", instanceId, props: {} },
        },
      },
      { signal },
    ).then((result) => {
      if (signal.aborted || result._tag !== "Success") return;
      if (isByHash) {
        byHash.set(instanceId, result.value);
        for (const stale of [...byHash.keys()].slice(0, -16)) byHash.delete(stale);
      }
      setAnswer({ instanceId, value: result.value });
    });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A render request to the CLI over RPC; a newer key aborts the one in flight.
  useEffect(() => {
    const controller = new AbortController();
    ask(key, controller.signal);
    return () => controller.abort();
  }, [key]);
  if (instanceId === null) return null;
  if (known !== undefined) return known;
  // While the mod's newer answer is on its way, the last one for this instance stays drawn.
  return answer !== null && answer.instanceId === instanceId ? answer.value : null;
}

function readStoredPalette(): ModPalette | null {
  try {
    const stored = localStorage.getItem(STORED_PALETTE);
    return stored === null ? null : restoreModPalette(JSON.parse(stored));
  } catch {
    return null;
  }
}

let documentSheets: { readonly fixed: CSSStyleSheet; readonly palette: CSSStyleSheet } | null =
  null;
function sheetsOnce() {
  if (documentSheets !== null) return documentSheets;
  const fixed = new CSSStyleSheet();
  fixed.replaceSync(modPaletteCss + glassCss + frostCss + themeStyleCss);
  documentSheets = { fixed, palette: new CSSStyleSheet() };
  return documentSheets;
}

/** Adopts the theme's sheets on the page and in mod surfaces; returns the undo. */
function paintPalette(documentCss: string, shadowCss: string): () => void {
  const root = document.documentElement;
  const sheets = sheetsOnce();
  sheets.palette.replaceSync(documentCss);
  paletteShadowSheet().replaceSync(shadowCss);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheets.fixed, sheets.palette];
  if (documentCss !== "") root.setAttribute("data-mod-palette", "");
  return () => {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (sheet) => sheet !== sheets.fixed && sheet !== sheets.palette,
    );
    paletteShadowSheet().replaceSync("");
    root.removeAttribute("data-mod-palette");
  };
}

/** Desktop's `Vi` and `ri`: marks <html> while a backdrop draws and sets its glass there. */
function markBackdrop(glass: Glass | null, mode: Mode): () => void {
  const root = document.documentElement;
  root.setAttribute("data-engine-backdrop-on", "");
  if (glass !== null) {
    root.setAttribute("data-engine-glass", "");
    root.style.setProperty("--engine-glass-blur", `${glass.blur}px`);
    root.style.setProperty("--engine-glass-opacity", `${Math.round(glass.opacity * 100)}%`);
    const isUnsuited = glass.tint !== undefined && !suitsMode(glass.tint, mode);
    if (isUnsuited) root.setAttribute("data-engine-glass-unsuited", "");
    if (glass.tint !== undefined && !isUnsuited)
      root.style.setProperty("--engine-glass-tint", opaque(glass.tint));
  }
  return () => {
    for (const name of [
      "data-engine-backdrop-on",
      "data-engine-glass",
      "data-engine-glass-unsuited",
    ])
      root.removeAttribute(name);
    for (const name of ["--engine-glass-blur", "--engine-glass-opacity", "--engine-glass-tint"])
      root.style.removeProperty(name);
  };
}

/** Desktop's `Cn` effect: the style's variables and marks on the transcript, and the tilt. */
function paintStyle(variables: ThemeStyleVariables): () => void {
  const root = document.documentElement;
  if (variables.hasRefusal)
    console.warn(
      "theme style: a rule puts text under 3:1 on what lies behind it, so it draws in the app's own text color and fill",
    );
  variables.variables.forEach((value, name) => root.style.setProperty(name, value));
  root.setAttribute("data-engine-style", variables.marks);
  themeStyleOn.set(true);
  const untilt = variables.isTilted ? tiltMessages(document.body) : undefined;
  return () => {
    untilt?.();
    themeStyleOn.set(false);
    root.removeAttribute("data-engine-style");
    variables.variables.forEach((_value, name) => root.style.removeProperty(name));
  };
}

/** Parsed sounds and styles by their source, so a re-render keeps the same object. */
const parsedSounds = new Map<string, ThemeSound | null>();
function soundOf(value: unknown): ThemeSound | null {
  if (value === undefined) return null;
  const key = JSON.stringify(value);
  const known = parsedSounds.get(key);
  if (known !== undefined) return known;
  const parsed = parseThemeSound(value);
  const sound = typeof parsed === "string" ? null : parsed;
  if (typeof parsed === "string") console.warn(`theme sound: ${parsed}`);
  parsedSounds.set(key, sound);
  return sound;
}

/**
 * A mod's `$.theme.set` while its thread is open, drawn as Desktop draws it: the palette over
 * the whole app, the light or dark mode, the backdrop with its frosted glass, the message
 * styles and the sound. Everything goes back to the person's own theme when it unmounts.
 */
export function ModTheme(props: { readonly thread: ModUiThread }) {
  const { thread } = props;
  const { resolvedTheme } = useTheme();
  const theme = useThemeAnswer(thread, "theme");
  const backdrop = useThemeAnswer(thread, "backdrop");
  const [stored] = useState(readStoredPalette);

  const themeProps = theme !== null && theme.hooked ? theme.props : null;
  const colors = themeProps === null ? undefined : themeColors(themeProps);
  const parsed = colors === undefined ? null : parseModPalette(colors);
  // Desktop paints the kept palette until the mod's own answer lands.
  const palette = theme === null ? stored : parsed;
  const isRefused = colors !== undefined && parsed === null;
  const mode = themeProps === null ? undefined : themeMode(themeProps);
  const styleHash = themeProps?.styleHash;
  const soundHash = themeProps?.soundHash;
  const style = useThemeAnswer(
    thread,
    typeof styleHash === "string" && HASH.test(styleHash) ? `style:${styleHash}` : null,
  );
  const sound = useThemeAnswer(
    thread,
    typeof soundHash === "string" && HASH.test(soundHash) ? `sound:${soundHash}` : null,
  );
  const plugin =
    themeProps !== null && typeof themeProps.plugin === "string" ? themeProps.plugin : null;

  const table = paletteTable(palette);
  const messageColors: MessageColors = {
    light: messageColorsOf(colors, palette, "light"),
    dark: messageColorsOf(colors, palette, "dark"),
  };
  const isThemed = themeProps !== null || palette !== null;
  const documentCss = palette === null ? "" : paletteDocumentCss(table, messageColors);
  const shadowCss = palette === null ? "" : paletteShadowCss(table, messageColors);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keeps the page's adopted stylesheets and <html> marks in step with the mod's palette while its thread is open.
  useLayoutEffect(
    () => (isThemed ? paintPalette(documentCss, shadowCss) : undefined),
    [isThemed, documentCss, shadowCss],
  );

  // Desktop keeps the last answered palette, or forgets it once the mod sets no colors.
  const kept = theme === null ? undefined : parsed === null ? null : JSON.stringify(parsed);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Saves the palette in localStorage where Desktop keeps it, so the next open paints it before the answer.
  useEffect(() => {
    if (kept === undefined) return;
    try {
      if (kept === null) localStorage.removeItem(STORED_PALETTE);
      else localStorage.setItem(STORED_PALETTE, kept);
    } catch {
      // Storage full or blocked: the palette still shows, it is only not kept.
    }
  }, [kept]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Logs once, as Desktop does, that a mod's palette fell under 3:1.
  useEffect(() => {
    if (isRefused) warnRefusedPalette();
  }, [isRefused]);

  // Desktop's Layer takes the theme instance's mode, else the backdrop instance's (`Bn(v) ?? Bn(y)`).
  const backdropMode = backdrop !== null && backdrop.hooked ? themeMode(backdrop.props) : undefined;
  const colorScheme = theme === null ? undefined : (mode ?? backdropMode);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Holds the app in the theme's mode (the module-level theme store) while the thread is open.
  useLayoutEffect(() => {
    setModColorScheme(colorScheme ?? null);
    return () => setModColorScheme(null);
  }, [colorScheme]);

  const codeTheme = palette === null ? undefined : palette.codeTheme;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Puts the palette's code theme over T3's (the module-level code theme store) while the thread is open.
  useLayoutEffect(() => {
    setModCodeTheme(codeTheme);
    return () => setModCodeTheme(undefined);
  }, [codeTheme]);

  const backdropProps = backdrop !== null && backdrop.hooked ? backdrop.props : null;
  const tree = backdrop !== null && backdrop.hooked ? backdrop.tree : null;
  const shader = tree === null ? null : shaderOf(tree);
  const svg = tree === null || shader !== null ? null : loneSvg(tree);
  const stillGround: StillGround | null =
    themeProps === null || (mode !== undefined && mode !== resolvedTheme)
      ? null
      : parseStillGround(themeProps.backdrop);
  const isBackdropOn = shader !== null || svg !== null || stillGround !== null;
  const glass = backdropProps === null || !isBackdropOn ? null : glassOf(backdropProps.glass);
  const backdropPlugin =
    backdropProps !== null && typeof backdropProps.plugin === "string"
      ? backdropProps.plugin
      : null;
  const hearsPointer = backdropProps !== null && backdropProps.isPointerHeard === true;

  const glassKey = glass === null ? null : JSON.stringify(glass);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Marks <html> while a backdrop draws and sets Desktop's --engine-glass-* there.
  useLayoutEffect(() => {
    if (!isBackdropOn) return undefined;
    return markBackdrop(glassKey === null ? null : glassOf(JSON.parse(glassKey)), resolvedTheme);
  }, [isBackdropOn, glassKey, resolvedTheme]);

  const act = useAtomCommand(modUiEnvironment.act, { reportFailure: false });
  const onBackdropClick = (x: number, y: number) => {
    if (!hearsPointer || backdropPlugin === null) return;
    void act({
      environmentId: thread.environmentId,
      input: {
        threadId: thread.threadId,
        action: {
          subtype: "ui_message",
          plugin: backdropPlugin,
          component: "Theme",
          instanceId: "backdrop",
          client: "backdrop",
          module: "pointer",
          data: { type: "click", x, y },
        },
      },
    });
  };

  const styleValue = style !== null && style.hooked ? style.props.style : undefined;
  const fontNames = useThemeFonts(
    thread,
    style !== null && style.hooked ? style.props.fonts : undefined,
  );
  const parsedStyle = styleValue === undefined ? null : parseThemeStyle(styleValue);
  const styleVariables =
    parsedStyle === null || typeof parsedStyle === "string"
      ? null
      : themeStyleVariables(parsedStyle, {
          messageColors: messageColors[resolvedTheme],
          literalOf: (token) => table[resolvedTheme][token] ?? "",
          fontNames: fontNames === undefined ? new Map() : fontNames,
          keepsOwnFont: false,
          isForOtherMode: mode !== undefined && mode !== resolvedTheme,
          isOverBackdrop: isBackdropOn,
        });
  const [paintedStyle, setPaintedStyle] = useState<{
    readonly key: string;
    readonly variables: ThemeStyleVariables;
  } | null>(null);
  const styleKey =
    styleVariables === null
      ? null
      : JSON.stringify([
          [...styleVariables.variables],
          styleVariables.marks,
          styleVariables.isTilted,
        ]);
  // The same variables keep one object, so the paint below runs only when they change.
  // While the style's fonts load (a second at most), the last style stays drawn, as on Desktop.
  if (fontNames !== undefined && styleKey !== (paintedStyle === null ? null : paintedStyle.key)) {
    setPaintedStyle(
      styleKey === null || styleVariables === null
        ? null
        : { key: styleKey, variables: styleVariables },
    );
  }
  const painted = paintedStyle === null ? null : paintedStyle.variables;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Sets the style's --engine-* variables and marks on <html> and tilts the rows, as Desktop does on its transcript.
  useLayoutEffect(() => (painted === null ? undefined : paintStyle(painted)), [painted]);

  const themeSound = soundOf(sound !== null && sound.hooked ? sound.props.sound : undefined);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Offers the theme's sound to the header's speaker control while the thread is open.
  useEffect(() => {
    themeSoundNow.set(themeSound);
    return () => themeSoundNow.set(null);
  }, [themeSound]);

  return (
    <>
      {isBackdropOn ? (
        <ModBackdropLayer
          tree={shader !== null || svg !== null ? tree : null}
          sceneName={backdropProps === null ? null : sceneNameOf(backdropProps)}
          plugin={backdropPlugin ?? plugin ?? ""}
          {...(stillGround === null || shader !== null || svg !== null
            ? {}
            : {
                groundStyle: stillGround.style,
                ground:
                  stillGround.drawing === undefined ? null : (
                    <StillDrawing drawing={stillGround.drawing} />
                  ),
              })}
          onBackdropClick={onBackdropClick}
          composer={() =>
            document.querySelector('[data-chat-composer-stack="true"]')?.getBoundingClientRect()
          }
        />
      ) : null}
      {themeSound === null ? null : <ModThemeSound thread={thread} sound={themeSound} />}
    </>
  );
}

/** Desktop's `xi`: a still ground's vector paths, stretched or tiled. */
function StillDrawing(props: { readonly drawing: NonNullable<StillGround["drawing"]> }) {
  const { width, height, paths, tile } = props.drawing;
  const scale = tile === undefined ? 1 : Math.sqrt((tile.width / width) * (tile.height / height));
  const patternId = useId();
  const drawn = paths.map((path) =>
    path.strokeWidth === undefined ? (
      <path key={`${path.d}|${path.color}`} d={path.d} fill={path.color} fillRule="evenodd" />
    ) : (
      <path
        key={`${path.d}|${path.color}|${path.strokeWidth}`}
        d={path.d}
        fill="none"
        stroke={path.color}
        strokeWidth={path.strokeWidth / scale}
        strokeLinecap="round"
        strokeLinejoin="round"
        {...(tile === undefined ? { vectorEffect: "non-scaling-stroke" } : {})}
      />
    ),
  );
  const viewBox = `0 0 ${width} ${height}`;
  if (tile === undefined)
    return (
      <svg className="absolute inset-0 size-full" viewBox={viewBox} preserveAspectRatio="none">
        {drawn}
      </svg>
    );
  return (
    <svg className="absolute inset-0 size-full">
      <defs>
        <pattern
          id={patternId}
          width={tile.width}
          height={tile.height}
          patternUnits="userSpaceOnUse"
          viewBox={viewBox}
          preserveAspectRatio="none"
        >
          {drawn}
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${patternId})`} />
    </svg>
  );
}
