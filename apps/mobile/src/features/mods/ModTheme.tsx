import {
  messageColorsOf,
  modPaletteThemeColors,
  paletteTable,
  parseModPalette,
  themeColors,
  themeMode,
  warnRefusedPalette,
} from "@t3tools/client-runtime/mod-palette";
import type { ModUiNode, ModUiRenderAnswer, ModUiSvgNode } from "@t3tools/contracts/modUi";
import { useEffect, useEffectEvent, useLayoutEffect, useState } from "react";

import { modUiEnvironment } from "../../state/modUi";
import { useAtomCommand } from "../../state/use-atom-command";
import { type ModUiThread, useInstanceInvalidation, useModUiThread } from "./ModUiThread";
import { type ModBackdrop, setModThemeOverride } from "./modThemeOverride";

/** Asks the CLI for one of the thread's `Theme` instances, and again when the mod invalidates it. */
function useThemeAnswer(
  thread: ModUiThread,
  instanceId: "theme" | "backdrop",
): ModUiRenderAnswer | null {
  const render = useAtomCommand(modUiEnvironment.render, { reportFailure: false });
  const invalidation = useInstanceInvalidation(thread.view, { component: "Theme", instanceId });
  const [answer, setAnswer] = useState<ModUiRenderAnswer | null>(null);
  const key = JSON.stringify([thread.environmentId, thread.threadId, instanceId, invalidation]);
  const ask = useEffectEvent((_key: string, signal: AbortSignal) =>
    render(
      {
        environmentId: thread.environmentId,
        input: {
          threadId: thread.threadId,
          request: { component: "Theme", instanceId, props: {} },
        },
      },
      { signal },
    ).then((result) => {
      if (!signal.aborted && result._tag === "Success") setAnswer(result.value);
    }),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A render request to the CLI over RPC; a newer key aborts the one in flight.
  useEffect(() => {
    const controller = new AbortController();
    void ask(key, controller.signal);
    return () => controller.abort();
  }, [key]);
  return answer;
}

/** The backdrop's Shader over its Svg, or its lone Svg through boxes of one child (Desktop's `Wi`). */
function backdropOf(tree: ModUiNode): ModBackdrop | null {
  if (typeof tree !== "string" && tree.type === "fragment" && tree.shader !== undefined) {
    const svg = tree.children?.find(
      (child): child is ModUiSvgNode => typeof child !== "string" && child.type === "Svg",
    );
    return svg === undefined ? null : { shader: tree.shader, svg: svg.props };
  }
  let node = tree;
  while (typeof node !== "string" && node.type === "Box") {
    const only = node.children?.length === 1 ? node.children[0] : undefined;
    if (only === undefined) return null;
    node = only;
  }
  return typeof node !== "string" && node.type === "Svg" ? { shader: null, svg: node.props } : null;
}

/**
 * A mod's `$.theme.set` while its thread is open: the palette over the app's colors, the mode it
 * asks for and the backdrop behind the conversation. Leaving the thread puts the person's own theme back.
 */
export function ModTheme() {
  const thread = useModUiThread();
  return thread === null ? null : <ServedTheme thread={thread} />;
}

function ServedTheme(props: { readonly thread: ModUiThread }) {
  const answer = useThemeAnswer(props.thread, "theme");
  const backdropAnswer = useThemeAnswer(props.thread, "backdrop");
  const themeProps = answer !== null && answer.hooked ? answer.props : null;
  const backdropProps =
    backdropAnswer !== null && backdropAnswer.hooked ? backdropAnswer.props : null;
  const backdrop =
    backdropAnswer !== null && backdropAnswer.hooked ? backdropOf(backdropAnswer.tree) : null;
  const colors = themeProps === null ? undefined : themeColors(themeProps);
  const palette = colors === undefined ? null : parseModPalette(colors);
  const isRefused = colors !== undefined && palette === null;
  // Desktop's Layer takes the theme instance's mode, else the backdrop instance's (`Bn(v) ?? Bn(y)`).
  const mode =
    (themeProps === null ? undefined : themeMode(themeProps)) ??
    (backdropProps === null ? undefined : themeMode(backdropProps)) ??
    null;
  const table = paletteTable(palette);
  const messageColors = {
    light: messageColorsOf(colors, palette, "light"),
    dark: messageColorsOf(colors, palette, "dark"),
  };
  const light = palette === null ? null : modPaletteThemeColors(table, messageColors, "light");
  const dark = palette === null ? null : modPaletteThemeColors(table, messageColors, "dark");
  const overrideKey =
    themeProps === null && backdrop === null ? null : JSON.stringify([mode, light, dark, backdrop]);
  const putOn = useEffectEvent(() =>
    setModThemeOverride({
      mode,
      colors: light === null || dark === null ? null : { light, dark },
      backdrop,
    }),
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Puts the theme over the app-wide appearance store while the thread is open, and takes it off on leaving.
  useLayoutEffect(() => {
    if (overrideKey === null) return undefined;
    putOn();
    return () => setModThemeOverride(null);
  }, [overrideKey]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Logs once, as Desktop does, that a mod's palette fell under 3:1.
  useEffect(() => {
    if (isRefused) warnRefusedPalette();
  }, [isRefused]);
  return null;
}
