import { View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { ModShader } from "./ModShader";
import { ModSvg } from "./ModSvg";
import { useModThemeOverride } from "./modThemeOverride";

/** The open thread's mod backdrop, drawn behind the conversation and deaf to touches. */
export function ModBackdrop() {
  const override = useModThemeOverride();
  const reduceMotion = useReducedMotion();
  if (override === null || override.backdrop === null) return null;
  const { backdrop } = override;
  return (
    <View pointerEvents="none" className="absolute inset-0 overflow-hidden">
      {backdrop.shader === null ? (
        <ModSvg svg={backdrop.svg} reduceMotion={reduceMotion} fill />
      ) : (
        <ModShader shader={backdrop.shader} svg={backdrop.svg} reduceMotion={reduceMotion} fill />
      )}
    </View>
  );
}
