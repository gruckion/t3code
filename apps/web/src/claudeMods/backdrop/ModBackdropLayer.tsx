import type { ModUiNode } from "@t3tools/contracts/modUi";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";

import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useTheme } from "~/hooks/useTheme";

import { ModShader } from "../shader/ModShader";
import { engineOf, svgDataUrl } from "./desktopBackdropShared.js";
import {
  loneSvgSource,
  movingMarkup,
  movingTree,
  shapeWith,
  stillTree,
} from "./desktopBackdropTree.js";
import { attachHold, type FlashHold, holdOf } from "./desktopFlashHold.js";
import { checkSvg, pinColorScheme, shaderAndSvgOf } from "./desktopMovingBackdrop.js";
import { ModMovingBackdrop } from "./ModMovingBackdrop";

// Desktop's backdrop component `Ia` (c95e4d2cf-BIj2DkPt.js, 7.37095.0) on T3's page. Ported: the
// motion decision, the still and moving shapes of the tree, the 5 s hold on a changed still tree,
// the flash hold on the layer and the moving Svg. Left out: the look transitions (`ca`) and the
// scenes dropped after a GPU restart (`ba`).

const SOFTWARE_COMPOSITING = "data-software-compositing";
const HELD_MS = 5000;
let hasWarnedUnplayable = false;

/** Desktop's `Da`: the page draws without the GPU, so nothing on it should move. */
function subscribeCompositing(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: [SOFTWARE_COMPOSITING],
  });
  return () => observer.disconnect();
}
const isSoftwareCompositing = () => document.documentElement.hasAttribute(SOFTWARE_COMPOSITING);
const isNever = () => false;

interface Held {
  readonly name: string | null;
  readonly text: string;
  readonly latest: ModUiNode | null;
  readonly shown: ModUiNode | null;
  readonly isSettled: boolean;
}
/** Desktop's `Sa`: a changed tree shows at once, and later changes wait for 5 s of quiet. */
function useHeldTree(tree: ModUiNode | null, name: string | null): ModUiNode | null {
  const text = JSON.stringify(tree);
  const [held, setHeld] = useState<Held>({
    name,
    text,
    latest: tree,
    shown: tree,
    isSettled: true,
  });
  const next: Held =
    held.name !== name
      ? { name, text, latest: tree, shown: tree, isSettled: true }
      : held.text !== text
        ? { name, text, latest: tree, shown: held.isSettled ? tree : held.shown, isSettled: false }
        : held;
  if (next !== held) setHeld(next);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Desktop's 5 s timer that lets the latest tree show once changes stop.
  useEffect(() => {
    if (next.isSettled) return undefined;
    const timer = setTimeout(
      () => setHeld({ ...next, shown: next.latest, isSettled: true }),
      HELD_MS,
    );
    return () => clearTimeout(timer);
  }, [next]);
  return next.shown;
}

export type ModBackdropLayerProps = {
  /** The `backdrop` instance's tree, once the mod answers it. */
  readonly tree: ModUiNode | null;
  /** `plugin/scene` from the backdrop's props, which names the scene across answers. */
  readonly sceneName: string | null;
  /** The still ground behind everything, and its drawing when it has one. */
  readonly groundStyle?: CSSProperties;
  readonly ground?: ReactNode;
  readonly plugin: string;
  readonly onBackdropClick: (x: number, y: number) => void;
  readonly composer: () => DOMRect | undefined;
};

/** The backdrop layer behind the app: the still tree, a moving Svg or a shader over it. */
export function ModBackdropLayer(props: ModBackdropLayerProps) {
  const { tree, sceneName, plugin } = props;
  const { resolvedTheme } = useTheme();
  const isReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const isSoftware = useSyncExternalStore(subscribeCompositing, isSoftwareCompositing, isNever);
  const isStill = isReducedMotion;
  const isMoving = !isSoftware && !isStill;
  const held = useHeldTree(isStill ? tree : null, isStill ? sceneName : null);
  const shown = held ?? tree;
  const drawnSource =
    shown === null ? undefined : loneSvgSource(shapeWith(isMoving ? movingTree : stillTree)(shown));
  const markup = isMoving && tree !== null ? movingMarkup(tree) : null;
  // Desktop's PointerBackdrop plays a shader only while motion is on, and only on Chromium.
  const shader =
    isMoving && tree !== null && engineOf(navigator) === "chromium" ? shaderAndSvgOf(tree) : null;
  const checked = shader === null ? null : checkSvg(shader.svg.props.source);
  const isUnplayable = shader !== null && checked === null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Warns once per page, as Desktop does, that a shader's Svg failed the check.
  useEffect(() => {
    if (!isUnplayable || hasWarnedUnplayable) return;
    hasWarnedUnplayable = true;
    console.warn(
      "backdrop shader: not played, as its Svg failed the check for moving scenes, which refuses lighting filters, feTile, images, fonts and outside addresses, among others. Remove them from the Svg.",
    );
  }, [isUnplayable]);

  // Desktop's `Ln`: one hold per layer, made once the layer is in the page.
  const [layerHold, setLayerHold] = useState<{
    readonly layer: HTMLDivElement;
    readonly hold: FlashHold;
  } | null>(null);
  const layer = layerHold === null ? null : layerHold.layer;
  const hold = layerHold === null ? null : layerHold.hold;
  const onLayer = (element: HTMLDivElement | null) => {
    if (element !== null && element !== layer)
      setLayerHold({ layer: element, hold: holdOf(document.body, element) });
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Ties Desktop's flash hold to the layer element while it is mounted.
  useLayoutEffect(
    () => (layer === null || hold === null ? undefined : attachHold(document.body, layer, hold)),
    [layer, hold],
  );

  const wasShown = useRef(false);
  // Desktop's `R`: hides the still tree while the moving Svg plays, and shows it again after.
  const onPlaying = (isPlaying: boolean) => {
    if (layer === null || hold === null) return;
    const drawn = layer.querySelector<HTMLElement>(":scope > :has([data-plugin-drawn])");
    const isUncovered =
      layer.isConnected &&
      layer.hasAttribute("data-engine-backdrop") &&
      layer.querySelector(":scope > canvas") === null;
    if (!isPlaying && drawn?.style.opacity && isUncovered) hold.charge();
    drawn?.style.setProperty("opacity", isPlaying ? "0" : "");
    const fades = isPlaying && wasShown.current;
    drawn?.style.setProperty("transition", fades ? "content-visibility 150ms allow-discrete" : "");
    drawn?.style.setProperty("content-visibility", isPlaying ? "hidden" : "");
  };
  const hasMarkup = markup !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Hides the still tree before a moving Svg first plays, as Desktop does.
  useLayoutEffect(() => {
    if (hasMarkup && !wasShown.current) onPlaying(true);
    wasShown.current = true;
  }, [hasMarkup, onPlaying]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Forgets the layer was shown when it goes while a moving Svg covers it.
  useLayoutEffect(
    () => () => {
      if (layer?.querySelector(":scope > canvas")) wasShown.current = false;
    },
    [layer],
  );

  return createPortal(
    <div
      ref={onLayer}
      aria-hidden
      inert
      data-engine-backdrop=""
      data-plugin-drawn={plugin}
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      style={props.groundStyle}
    >
      <div className="absolute inset-0">
        <div className="absolute inset-0" data-plugin-drawn="Backdrop">
          {drawnSource === undefined ? (
            props.ground
          ) : (
            <img
              src={svgDataUrl(drawnSource)}
              alt=""
              draggable={false}
              className="absolute inset-0 size-full max-w-none"
            />
          )}
        </div>
      </div>
      {markup === null || hold === null ? null : (
        <ModMovingBackdrop markup={markup} hold={hold} onPlaying={onPlaying} />
      )}
      {shader === null || checked === null ? null : (
        <ModShader
          ir={shader.shader.ir}
          svg={{ ...shader.svg.props, source: pinColorScheme(checked.markup, resolvedTheme) }}
          isMoving={checked.isMoving}
          isSvgHidden
          onBackdropClick={props.onBackdropClick}
          composer={props.composer}
          {...(Array.isArray(shader.shader.values) &&
          shader.shader.values.every((value) => typeof value === "number")
            ? { values: shader.shader.values }
            : {})}
        />
      )}
    </div>,
    document.body,
  );
}
