import { useEffect, useState } from "react";

import { followReadAloud, requestReadAloudFollow } from "./readAloudFollow";
import { subscribeReadAloudPoint } from "./readAloudHighlights";
import { readAloudPlayer } from "./readAloudSession";
import { createReadAloudSurface } from "./readAloudSurface";

/** Matches `--read-aloud-block` and `--read-aloud-word` in the web app's index.css. */
const READ_ALOUD_INFO_RGB = "59, 130, 246";
const READ_ALOUD_TINT = {
  light: { block: 0.09, word: 0.32 },
  dark: { block: 0.3, word: 0.6 },
};

export function readAloudTintColors(dark: boolean) {
  const alpha = dark ? READ_ALOUD_TINT.dark : READ_ALOUD_TINT.light;
  return {
    block: `rgba(${READ_ALOUD_INFO_RGB}, ${alpha.block})`,
    word: `rgba(${READ_ALOUD_INFO_RGB}, ${alpha.word})`,
  };
}

/** Wires one markdown view to read aloud while the reply with `readAloudKey` is read. */
export function useReadAloudHighlight(readAloudKey: string | undefined) {
  const [surface] = useState(() =>
    createReadAloudSurface({
      follow: followReadAloud,
      seekToOffset: (offset) => {
        requestReadAloudFollow();
        readAloudPlayer.seekToOffset(offset);
      },
    }),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes this view to the read-aloud clock while its reply is mounted
  useEffect(() => {
    if (readAloudKey === undefined) return;
    const unsubscribe = subscribeReadAloudPoint(readAloudKey, surface.update);
    return () => {
      unsubscribe();
      surface.update(null);
    };
  }, [readAloudKey, surface]);
  return surface;
}
