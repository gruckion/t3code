import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useTheme } from "~/hooks/useTheme";

import { createImageFrost } from "./desktopBackdropTree.js";
import { engineOf, textLookOf, withTextLook } from "./desktopBackdropShared.js";
import type { FlashHold } from "./desktopFlashHold.js";
import { createScreen, pinColorScheme, playMovingSvg } from "./desktopMovingBackdrop.js";

/**
 * Desktop's `ni` (c95e4d2cf-BIj2DkPt.js, 7.37095.0): a moving Svg, played on a canvas only through
 * frames the flash hold admits. The image itself stays hidden. Render it as a direct child of the
 * backdrop layer; `onPlaying` hears when the frames show and when the Svg goes still.
 */
export function ModMovingBackdrop(props: {
  readonly markup: string;
  readonly hold: FlashHold;
  readonly onPlaying: (isPlaying: boolean) => void;
}) {
  const { markup, hold, onPlaying } = props;
  const { resolvedTheme } = useTheme();
  const imageRef = useRef<HTMLImageElement>(null);
  const stillFor = useRef<string | null>(null);
  // Desktop asks a growthbook flag too; T3 treats it as on.
  const isFrosted = engineOf(navigator) === "chromium";
  const [frost] = useState(() => (isFrosted ? createImageFrost() : null));
  const frostNow = useRef(frost);
  const [screen] = useState(createScreen);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Closes the frost panes when the backdrop layer itself goes, as Desktop does.
  useLayoutEffect(() => {
    const layer = imageRef.current?.parentElement;
    return () => {
      if (layer?.isConnected !== true) frost?.close();
    };
  }, [frost]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Closes the frost panes when only this image goes and the layer stays.
  useEffect(() => {
    const image = imageRef.current;
    frostNow.current = frost;
    return () => {
      if (image?.isConnected === true) frost?.close();
    };
  }, [frost]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Hands the screen back to the hold when the backdrop goes, so the next scene can take it.
  useEffect(
    () => () => void screen.close(hold, undefined, () => frostNow.current?.close()),
    [screen, hold],
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Plays the Svg (an image, a canvas and the GPU reads) while this markup is shown.
  useEffect(() => {
    const image = imageRef.current;
    const box = image === null ? null : image.parentElement;
    if (stillFor.current !== markup) stillFor.current = null;
    if (
      image === null ||
      box === null ||
      stillFor.current !== null ||
      engineOf(navigator) !== "chromium"
    ) {
      onPlaying(false);
      return undefined;
    }
    const look = textLookOf(image)();
    const pinned = pinColorScheme(markup, resolvedTheme);
    return playMovingSvg({
      image,
      box,
      markup: look === null ? pinned : withTextLook(pinned, look),
      asked: markup,
      frost,
      screen,
      hold,
      onPlaying: () => onPlaying(true),
      onGoStill: (willReturn) => {
        stillFor.current = willReturn ? null : markup;
        onPlaying(false);
      },
    });
  }, [markup, resolvedTheme, screen, hold, frost, onPlaying]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Tells the layer the Svg stopped when this goes.
  useEffect(() => () => onPlaying(false), [onPlaying]);

  return (
    <img
      ref={imageRef}
      alt=""
      className="absolute inset-0 size-full max-w-none bg-background opacity-0"
    />
  );
}
