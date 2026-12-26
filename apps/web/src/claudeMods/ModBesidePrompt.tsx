import { useLayoutEffect, useRef, useState } from "react";

import { observeResize } from "~/lib/observeResize";

import { ModDrawing } from "./ModDrawing";
import { MOD_SURFACES } from "./surfaces";

/** The gutter's right margin, so a cell never touches the window edge. */
const EDGE_PX = 8;

/** The first ancestor wider than the composer: the column whose free gutter Desktop uses. */
function columnOf(composer: HTMLElement): HTMLElement | null {
  let parent = composer.parentElement;
  while (parent !== null && parent.clientWidth <= composer.clientWidth + 1) {
    parent = parent.parentElement;
  }
  return parent;
}

/**
 * Desktop's BesidePrompt site (c95e4d2cf `$c`, `Qc`): the free gutter to the right of the
 * message box, where a mod draws a small thing (a meter, a glyph, a sprite) that gives the
 * composer nothing up. It is asked as `site:beside-prompt` with the gutter's size in cells.
 */
export function ModBesidePrompt(props: { readonly isWorking: boolean }) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const [gutter, setGutter] = useState(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Measures the free gutter beside the composer in the DOM.
  useLayoutEffect(() => {
    const composer = anchorRef.current?.parentElement;
    const column = composer === null || composer === undefined ? null : columnOf(composer);
    if (composer === null || composer === undefined || column === null) return undefined;
    const update = () =>
      setGutter(
        Math.max(
          0,
          Math.floor(
            column.getBoundingClientRect().right - composer.getBoundingClientRect().right - EDGE_PX,
          ),
        ),
      );
    update();
    return observeResize([composer, column], update);
  }, []);
  const site = MOD_SURFACES.BesidePrompt;
  const { isWorking } = props;
  return (
    <div
      ref={anchorRef}
      aria-hidden
      data-engine-site="BesidePrompt"
      className="pointer-events-none absolute bottom-0 select-none print:hidden"
      style={{ left: "100%", width: gutter, height: "14lh" }}
    >
      {gutter <= 0 ? null : (
        <ModDrawing
          component="BesidePrompt"
          instanceId="site:beside-prompt"
          propsOf={(metrics) => site.propsOf(metrics, { isWorking })}
          surfaceCss={site.surfaceCss}
          shapeTree={site.shapeTree}
          className="block h-full w-full overflow-clip"
          blankClassName="invisible block h-full w-full"
        />
      )}
    </div>
  );
}
