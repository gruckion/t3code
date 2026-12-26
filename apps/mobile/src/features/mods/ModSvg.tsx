import type { ModUiSvgNode } from "@t3tools/contracts/modUi";
import { Platform, StyleSheet, Text, View } from "react-native";
import { SvgCss } from "react-native-svg/css";
import { WebView } from "react-native-webview";

type SvgProps = ModUiSvgNode["props"];

const ANIMATES = /@keyframes|animation\s*:|<animate|<set[\s>]/i;
const SIZE = /^\s*([\d.]+)(?:px)?\s*$/;

/** The picture's own size: its `width`/`height`, else its viewBox, as the web's `<img>` sizes it. */
function intrinsicSize(source: string): { readonly width: number; readonly height: number } | null {
  const root = /<svg\b[^>]*>/i.exec(source)?.[0];
  if (root === undefined) return null;
  const attr = (name: string) =>
    new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(root)?.[1];
  const width = SIZE.exec(attr("width") ?? "")?.[1];
  const height = SIZE.exec(attr("height") ?? "")?.[1];
  if (width !== undefined && height !== undefined) {
    return { width: Number.parseFloat(width), height: Number.parseFloat(height) };
  }
  const box = attr("viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number.parseFloat);
  const [, , boxWidth, boxHeight] = box ?? [];
  return boxWidth !== undefined && boxHeight !== undefined && boxWidth > 0 && boxHeight > 0
    ? { width: boxWidth, height: boxHeight }
    : null;
}

const side = (value: number | undefined) =>
  value !== undefined && Number.isFinite(value) && value > 0 ? Math.min(value, 4_096) : undefined;

/** Desktop's scrub, short of a DOM: no scripts, foreign content, frames or outside links. */
export function scrubbedSvg(source: string): string | null {
  if (source.length > 131_072 || !/^\s*(?:<\?xml[^>]*>\s*)?<svg\b/i.test(source)) return null;
  return source
    .replace(/<(script|foreignObject|iframe|a)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(script|foreignObject|iframe)\b[^>]*\/>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s(?:xlink:)?href\s*=\s*("(?!#|data:image\/)[^"]*"|'(?!#|data:image\/)[^']*')/gi, "");
}

const FRAME_HEAD =
  `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'none'">` +
  "<style>:root{color-scheme:light dark}html,body{margin:0;height:100%;background:transparent;overflow:hidden}body>svg{display:block;width:100%;height:100%}</style>";
/** Reduced motion: every CSS animation lands on its last frame at once. */
const STILL =
  "<style>*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important;transition:none!important}</style>";

/**
 * A mod's Svg. A still picture draws natively; one that animates (CSS keyframes or SMIL), or that
 * Desktop draws in a frame (`isInteractive`), plays in a script-free web view, as Desktop's
 * `<img>` and sandboxed iframe do.
 */
export function ModSvg(props: {
  readonly svg: SvgProps;
  readonly reduceMotion: boolean;
  /** Fills its parent, as a backdrop does, instead of taking the picture's own size. */
  readonly fill?: boolean;
}) {
  const { source, alt } = props.svg;
  const clean = scrubbedSvg(source);
  const own = intrinsicSize(source);
  const width = side(props.svg.width) ?? own?.width;
  const height = side(props.svg.height) ?? own?.height;
  if (clean === null || width === undefined || height === undefined) {
    return (
      <Text accessibilityRole="image" accessibilityLabel={alt}>
        {alt}
      </Text>
    );
  }
  const box =
    props.fill === true
      ? StyleSheet.absoluteFill
      : { width, maxWidth: "100%" as const, aspectRatio: width / height };
  const isFramed = props.svg.isInteractive === true || ANIMATES.test(clean);
  if (!isFramed) {
    return (
      <View accessible accessibilityRole="image" accessibilityLabel={alt} style={box}>
        <SvgCss xml={clean} width="100%" height="100%" />
      </View>
    );
  }
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={alt}
      style={box}
      pointerEvents={props.svg.isInteractive === true ? "auto" : "none"}
    >
      <WebView
        originWhitelist={["*"]}
        source={{ html: FRAME_HEAD + (props.reduceMotion ? STILL : "") + clean }}
        style={{ flex: 1, backgroundColor: "transparent" }}
        containerStyle={{ backgroundColor: "transparent" }}
        opaque={false}
        javaScriptEnabled={false}
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        androidLayerType={Platform.OS === "android" ? "hardware" : undefined}
        onShouldStartLoadWithRequest={(request) => !/^https?:/i.test(request.url)}
      />
    </View>
  );
}
