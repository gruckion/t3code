import { useEffect, useEffectEvent, useState } from "react";

import { modUiEnvironment } from "~/state/modUi";
import { useAtomCommand } from "~/state/use-atom-command";

import type { ModUiThread } from "../ModUiThread";
import { loadThemeFonts, noThemeFonts, type ThemeFont } from "./desktopThemeFonts.js";

/** Desktop waits this long for a style's fonts, then draws the style without them. */
const FONT_WAIT_MS = 1000;

/**
 * Desktop's `ht` and `gt`: loads the fonts a style's answer lists, adds them to the page under
 * private names, and gives each family's private name. Undefined while the fonts are still on
 * their way, for at most a second.
 */
export function useThemeFonts(
  thread: ModUiThread,
  list: unknown,
): ReadonlyMap<string, string> | undefined {
  const render = useAtomCommand(modUiEnvironment.render, { reportFailure: false });
  const fonts: ReadonlyArray<unknown> | null = Array.isArray(list) ? list : null;
  const [loaded, setLoaded] = useState<{
    readonly list: ReadonlyArray<unknown>;
    readonly fonts: ReadonlyArray<ThemeFont>;
  } | null>(null);

  const load = useEffectEvent((wanted: ReadonlyArray<unknown>, isCancelled: () => boolean) =>
    loadThemeFonts(
      (request) =>
        render({
          environmentId: thread.environmentId,
          input: {
            threadId: thread.threadId,
            request: {
              component: request.component,
              instanceId: request.requestId,
              props: request.props,
            },
          },
        }).then((result) => (result._tag === "Success" ? result.value : undefined)),
      wanted,
      isCancelled,
    ),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Fetches the style's fonts from the CLI in chunks; a newer list cancels the one in flight.
  useEffect(() => {
    if (fonts === null) return undefined;
    let isCancelled = false;
    const timer = window.setTimeout(
      () => setLoaded({ list: fonts, fonts: noThemeFonts }),
      FONT_WAIT_MS,
    );
    void load(fonts, () => isCancelled).then((next) => {
      window.clearTimeout(timer);
      if (!isCancelled) setLoaded({ list: fonts, fonts: next });
    });
    return () => {
      isCancelled = true;
      window.clearTimeout(timer);
    };
  }, [fonts]);

  const ready =
    fonts === null
      ? noThemeFonts
      : loaded !== null && loaded.list === fonts
        ? loaded.fonts
        : undefined;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Adds the loaded faces to document.fonts while the style uses them.
  useEffect(() => {
    if (ready === undefined) return undefined;
    const faces = ready.map(
      (font) =>
        new FontFace(font.privateName, font.bytes, {
          weight: font.weight,
          style: font.isItalic ? "italic" : "normal",
        }),
    );
    for (const face of faces) {
      // A face the browser cannot read drops out; the family's next name shows.
      face.loaded.catch(() => undefined);
      document.fonts.add(face);
    }
    return () => faces.forEach((face) => document.fonts.delete(face));
  }, [ready]);

  return ready === undefined
    ? undefined
    : new Map(ready.map((font) => [font.family, font.privateName]));
}
