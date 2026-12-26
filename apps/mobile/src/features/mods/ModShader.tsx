import modShaderScript from "@t3tools/mobile-mod-shader";
import type { ModUiShaderProps, ModUiSvgNode } from "@t3tools/contracts/modUi";
import { useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";

import { ModSvg, scrubbedSvg } from "./ModSvg";

const ANIMATES = /@keyframes|animation\s*:|<animate|<set[\s>]/i;

const DOCUMENT_HEAD =
  `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">` +
  "<style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}</style>";

/** The wire sends a Shader's `values` as a number array; anything else plays the defaults. */
function shaderValues(values: unknown): ReadonlyArray<number> | undefined {
  return Array.isArray(values) && values.every((value) => typeof value === "number")
    ? values
    : undefined;
}

function stateOf(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "state") : null;
  } catch {
    return null;
  }
}

/**
 * A `Shader` element: its Svg, with the shader played over it on the GPU in a web view. With
 * reduced motion, or once the shader stops (a flash, too slow, the GPU lost), the Svg shows.
 */
export function ModShader(props: {
  readonly shader: ModUiShaderProps;
  readonly svg: ModUiSvgNode["props"];
  readonly reduceMotion: boolean;
  /** Fills its parent, as a backdrop does, instead of taking the Svg's size. */
  readonly fill?: boolean;
}) {
  const [isStopped, setStopped] = useState(false);
  const clean = scrubbedSvg(props.svg.source);
  if (props.reduceMotion || isStopped || clean === null) {
    return <ModSvg svg={props.svg} reduceMotion={props.reduceMotion} fill={props.fill} />;
  }
  const start = JSON.stringify({
    ir: props.shader.ir,
    values: shaderValues(props.shader.values),
    svg: clean,
    isMoving: ANIMATES.test(clean),
  }).replace(/</g, "\\u003c");
  const html = `${DOCUMENT_HEAD}<body><script>${modShaderScript};T3ModShaderStream.start(${start});</script>`;
  const width = props.svg.width;
  const height = props.svg.height;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={props.svg.alt}
      pointerEvents="none"
      style={
        props.fill === true
          ? StyleSheet.absoluteFill
          : width === undefined || height === undefined
            ? { alignSelf: "stretch", aspectRatio: 16 / 9 }
            : { width, maxWidth: "100%", aspectRatio: width / height }
      }
    >
      <WebView
        originWhitelist={["*"]}
        source={{ html }}
        style={{ flex: 1, backgroundColor: "transparent" }}
        containerStyle={{ backgroundColor: "transparent" }}
        opaque={false}
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        androidLayerType={Platform.OS === "android" ? "hardware" : undefined}
        onShouldStartLoadWithRequest={(request) => !/^https?:/i.test(request.url)}
        onMessage={(event) => {
          if (stateOf(event.nativeEvent.data) === "stopped") setStopped(true);
        }}
        onContentProcessDidTerminate={() => setStopped(true)}
        onRenderProcessGone={() => setStopped(true)}
      />
    </View>
  );
}
