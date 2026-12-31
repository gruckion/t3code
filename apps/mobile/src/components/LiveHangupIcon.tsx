import { useIsFocused } from "@react-navigation/native";
import { useEffect, useRef } from "react";
import { Animated, Easing, useAnimatedValue, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useAppActive, useReduceMotionEnabled } from "../lib/appState";
import { SymbolView } from "./ui/AppSymbol";

const dashes = Array.from({ length: 12 }, (_, index) => (
  <Path
    key={index}
    d="M16 2.4 A13.6 13.6 0 0 1 19.75 2.93"
    transform={`rotate(${index * 30} 16 16)`}
    fill="none"
    stroke="white"
    strokeWidth={1.5}
    strokeLinecap="round"
    strokeOpacity={0.2 + 0.8 * (index / 11) ** 2}
  />
));

export function LiveHangupIcon({
  diameter,
  size,
  state,
}: {
  readonly diameter: number;
  readonly size: number;
  readonly state: "connecting" | "thinking" | "ready";
}) {
  const showRing = state !== "ready";
  const reducedMotion = useReduceMotionEnabled();
  const active = useAppActive();
  const focused = useIsFocused();
  const animate = active && focused && !reducedMotion;
  const progress = useAnimatedValue(showRing ? 1 : 0, { useNativeDriver: true });
  const rotation = useAnimatedValue(0, { useNativeDriver: true });
  const previous = useRef(showRing);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drive the native icon transition and stop the loop when hidden or interrupted
  useEffect(() => {
    const target = showRing ? 1 : 0;
    if (!animate || previous.current === showRing) {
      progress.setValue(target);
    } else {
      Animated.timing(progress, {
        toValue: target,
        duration: 240,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
        isInteraction: false,
      }).start();
    }
    previous.current = showRing;
    if (!animate || !showRing) return;
    rotation.setValue(0);
    const spin = Animated.loop(
      Animated.timing(rotation, {
        toValue: 1,
        duration: 1800,
        easing: Easing.linear,
        useNativeDriver: true,
        isInteraction: false,
      }),
    );
    spin.start();
    return () => spin.stop();
  }, [animate, showRing, progress, rotation]);

  const phone = Animated.subtract(1, progress);
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="items-center justify-center"
      style={{ width: diameter, height: diameter }}
    >
      <Animated.View
        style={{
          position: "absolute",
          opacity: progress,
          transform: [
            {
              rotate: rotation.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }),
            },
          ],
        }}
      >
        <Svg width={diameter} height={diameter} viewBox="0 0 32 32">
          {dashes}
        </Svg>
      </Animated.View>
      <Animated.View
        style={{
          position: "absolute",
          opacity: phone,
          transform: [
            { scaleX: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0.8] }) },
            { scaleY: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] }) },
          ],
        }}
      >
        <SymbolView
          name="phone.down.fill"
          size={size}
          weight="semibold"
          tintColorClassName="accent-primary-foreground"
          type="monochrome"
        />
      </Animated.View>
      <Animated.View
        style={{
          opacity: progress,
          transform: [
            {
              scaleY:
                state === "connecting" && animate
                  ? rotation.interpolate({
                      inputRange: [0, 0.25, 0.5, 0.75, 1],
                      outputRange: [1, 0.55, 1, 0.55, 1],
                    })
                  : progress.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }),
            },
          ],
        }}
      >
        <SymbolView
          name={state === "connecting" ? "waveform" : "brain"}
          size={size}
          weight="medium"
          tintColorClassName="accent-primary-foreground"
          type="monochrome"
        />
      </Animated.View>
    </View>
  );
}
