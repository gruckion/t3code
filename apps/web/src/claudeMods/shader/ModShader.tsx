import { useEffect, useEffectEvent, useRef } from "react";

import type { ModUiSvgNode } from "@t3tools/contracts/modUi";

import { engineOf } from "../backdrop/desktopBackdropShared.js";
import {
  createFrost,
  type Frost,
  levelsOf,
  veilColors,
} from "../backdrop/desktopMovingBackdrop.js";
import {
  createBackdropEngine,
  type EngineMessage,
  type EngineReply,
  type GpuSpeed,
} from "@t3tools/client-runtime/mod-shader-engine";

type SvgProps = ModUiSvgNode["props"];

// Ported from Claude Desktop 7.37095.0 (pretty/cc163ab8f-rtg573Zr.js, `PointerBackdrop`).
// Timings, rests and storage keys match Desktop so a shader starts, pauses and gives up the same.
// The worker's small frames paint the frosted glass panes (`be`), and the veils go with the stage.

const START_MS = 1000;
const UNSURE_RETRY_MS = 1500;
type Stop = "flash" | "slow" | "lost";
const REST_MS: Readonly<Record<Stop, number>> = { flash: 60_000, slow: 300_000, lost: 300_000 };
const STOPPED_BECAUSE: Readonly<Record<Stop, string>> = {
  flash: "it flashed",
  slow: "it ran too slowly",
  lost: "it lost the GPU",
};
const REST_UNTIL = "backdrop-shader-rest-until";
const PLAYING_AT = "backdrop-shader-playing-at";

// Shared by every backdrop on the page, as in Desktop.
let gpu: GpuSpeed | undefined;
let unsureTries = 2;
let unsureAfter = 0;
let restUntil = 0;
let carried: unknown;
let partedAt = 0;
let parting: Promise<void> = Promise.resolve();

const holdOff = (ms: number) => {
  restUntil = Math.max(restUntil, Date.now() + ms);
};
const restAll = (ms: number) => {
  const until = Number(localStorage.getItem(REST_UNTIL)) || 0;
  localStorage.setItem(REST_UNTIL, String(Math.max(until, Date.now() + ms)));
};
// Resting, or a shader was playing when the app last closed (it may have taken the GPU down).
const isResting = () => {
  const since = Date.now() - Number(localStorage.getItem(PLAYING_AT));
  return (
    Date.now() < Number(localStorage.getItem(REST_UNTIL)) || (since > 3000 && since < REST_MS.lost)
  );
};

let canPlay: boolean | undefined;
const hasWebGl2 = () => {
  if (canPlay === undefined) {
    const probe = document
      .createElement("canvas")
      .getContext("webgl2", { powerPreference: "low-power" });
    canPlay = probe !== null;
    probe?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return canPlay;
};

const svgUrl = (source: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;

// Where a press lands on the app rather than the bare backdrop: a control, text, or a painted box.
const PRESSABLE =
  "a,button,input,textarea,select,label,summary,img,svg,canvas,iframe,video,[contenteditable],[draggable=true],[role=button],[role=link],[role=tab],[role=checkbox],[role=radio],[role=switch],[role=option],[role=slider],[role=treeitem],[role=toolbar],[role=separator],[role=dialog]";
const isPainted = (style: CSSStyleDeclaration) =>
  style.outlineStyle !== "none" ||
  style.backgroundColor !== "rgba(0, 0, 0, 0)" ||
  style.backgroundImage !== "none" ||
  style.backdropFilter !== "none" ||
  style.boxShadow !== "none";
function isOverApp(target: EventTarget | null, host: HTMLElement) {
  if (!(target instanceof Element)) return false;
  if (host.contains(target)) return false;
  if (target.closest(PRESSABLE) !== null) return true;
  if (
    [...target.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
    )
  )
    return true;
  if (!["auto", "default"].includes(getComputedStyle(target).cursor)) return true;
  for (
    let at: Element | null = target;
    at !== null && at !== document.body;
    at = at.parentElement
  ) {
    if (isPainted(getComputedStyle(at))) return true;
  }
  return false;
}

export type ModShaderProps = {
  /** The `Shader` element's compiled graph, as the CLI sends it. */
  readonly ir: unknown;
  /** The element's `values`, in the order the shader file declares them. */
  readonly values?: readonly number[];
  /** The one `Svg` child: shown alone until the shader draws, and wherever it cannot play. */
  readonly svg: SvgProps;
  /** A press on the bare backdrop, 0 to 1 across and down, rounded to 1/64 (`ui.pointer`). */
  readonly onBackdropClick?: (x: number, y: number) => void;
  /** The prompt box, which the shader reads as `composer`. */
  readonly composer?: () => DOMRect | undefined;
  /** The Svg animates, so the shader reads a fresh picture of it every other frame. */
  readonly isMoving?: boolean;
  /** The backdrop layer draws the still Svg itself, as Desktop does, so this picture stays hidden. */
  readonly isSvgHidden?: boolean;
};

/**
 * A `Backdrop`'s `Shader` element: the Svg, with the shader played over it on the GPU in a
 * worker (or on the page where a canvas cannot move to a worker). It fills its parent, so
 * place it in a positioned box behind the app.
 */
export function ModShader({
  ir,
  values,
  svg,
  onBackdropClick,
  composer,
  isMoving = false,
  isSvgHidden = false,
}: ModShaderProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const postRef = useRef<((message: EngineMessage, transfer?: Transferable[]) => void) | null>(
    null,
  );
  const click = useEffectEvent((x: number, y: number) => onBackdropClick?.(x, y));
  const composerBox = useEffectEvent(() => composer?.());
  const currentValues = useEffectEvent(() => values);
  const scene = JSON.stringify(ir);
  const valuesKey = JSON.stringify(values);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Runs the shader engine (a worker and its canvas) while this scene is mounted, and parts it on unmount.
  useEffect(() => {
    const host = hostRef.current;
    const image = imageRef.current;
    if (host === null || image === null) return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    if (motion.matches || !hasWebGl2() || isResting()) return;

    const canvas = document.createElement("canvas");
    canvas.className = "absolute inset-0 size-full opacity-0 transition-opacity duration-500";
    const brush = new OffscreenCanvas(1, 1).getContext("2d");
    const small = document.createElement("canvas");
    small.width = 64;
    small.height = 40;
    const smallInk = small.getContext("2d", { willReadFrequently: true });
    const frostPicture = new OffscreenCanvas(64, 40);
    // Desktop asks a growthbook flag too; T3 treats it as on.
    const isFrosted = engineOf(navigator) === "chromium";
    let frost: Frost | null = null;
    let drawnAt = Infinity;
    let worker: Worker | null = null;
    let isStopped = false;
    let isUnfit = false;
    let unfitAt = -Infinity;
    let isPictured = false;
    let isPaused = true;
    let asksGpu = false;
    let startedAt: number | null = null;
    let stage = "";
    let drawn: readonly [number, number] = [0, 0];
    let finishParting: (() => void) | null = null;
    let movingFrame = 0;

    const post = (message: EngineMessage, transfer: Transferable[] = []) =>
      postRef.current?.(message, transfer);
    const forget = () => localStorage.removeItem(PLAYING_AT);
    const closeFrost = () => {
      frost?.close();
      frost = null;
    };
    // Desktop's `be`: frost follows the canvas while it shows, half a second after it first draws.
    const paintFrost = () => {
      const root = canvas.closest("[data-engine-glass]");
      if (root === null || isStopped || canvas.style.opacity !== "1") return closeFrost();
      if (frost === null && Date.now() - drawnAt < 500) return;
      frost ??= createFrost(root, canvas);
      frost.paint(frostPicture, canvas.clientWidth, canvas.clientHeight);
    };

    const sendUnderlay = () => {
      if (brush === null || !image.complete || image.naturalWidth * drawn[0] <= 0 || isUnfit)
        return;
      brush.canvas.width = Math.ceil(drawn[0]);
      brush.canvas.height = Math.ceil(drawn[1]);
      brush.fillStyle = getComputedStyle(image).backgroundColor;
      brush.fillRect(0, 0, brush.canvas.width, brush.canvas.height);
      brush.drawImage(image, 0, 0, brush.canvas.width, brush.canvas.height);
      const picture = brush.canvas.transferToImageBitmap();
      post({ kind: "underlay", picture, isMoving }, [picture]);
      isPictured = true;
    };

    const sendStage = () => {
      const rect = image.getBoundingClientRect();
      const hasArea = rect.width * rect.height > 0;
      const isShown = document.visibilityState === "visible" && hasArea;
      const paused = !isShown || !isPictured || isUnfit || Date.now() - unfitAt < START_MS;
      const ratio = Math.min(devicePixelRatio, 2);
      const box = composerBox();
      const composerRect: readonly [number, number, number, number] | undefined =
        box === undefined
          ? undefined
          : [box.left - rect.left, box.top - rect.top, box.width, box.height];
      const backgroundImage = getComputedStyle(image).backgroundImage;
      if (startedAt !== null && !isShown) startedAt = Date.now();
      if (paused) forget();
      else localStorage.setItem(PLAYING_AT, String(Date.now()));
      if (paused !== isPaused) {
        isPaused = paused;
        post({ kind: "pause", isPaused: paused });
      }
      if (
        asksGpu &&
        isUnfit &&
        isShown &&
        Date.now() >= Math.max(restUntil, gpu === "unsure" ? unsureAfter : 0) &&
        !isResting()
      ) {
        unsureTries -= Number(gpu === "unsure");
        asksGpu = false;
        unsureAfter = Date.now() + UNSURE_RETRY_MS;
        if (startedAt === null) startedAt = Date.now();
        stage = "";
        post({ kind: "gpu", gpu: gpu === "unsure" ? undefined : gpu });
      }
      const next = [
        Math.round(rect.width),
        Math.round(rect.height),
        ratio,
        composerRect,
        backgroundImage,
        image.complete,
      ].join();
      if (next === stage || !isShown || smallInk === null) return;
      stage = next;
      post({
        kind: "stage",
        stage: {
          width: rect.width,
          height: rect.height,
          ratio,
          isPictured: image.complete,
          composer: composerRect,
          veils: (backgroundImage.match(veilColors) ?? []).map((color) =>
            levelsOf(smallInk, color),
          ),
        },
      });
    };

    const stop = () => {
      if (isStopped) return;
      isStopped = true;
      clearTimeout(startTimer);
      clearInterval(stageTimer);
      cancelAnimationFrame(movingFrame);
      removeEventListener("blur", forget);
      document.removeEventListener("visibilitychange", forget);
      removeEventListener("pagehide", forget);
      motion.removeEventListener("change", onMotion);
      image.removeEventListener("load", onImage);
      stopPointers?.();
      closeFrost();
    };
    const finish = () => {
      stop();
      if (worker !== null) forget();
      finishParting?.();
      canvas.remove();
      worker?.terminate();
      postRef.current = null;
    };

    const onReply = (reply: EngineReply) => {
      if (reply instanceof ImageData) {
        frostPicture.getContext("2d")?.putImageData(reply, 0, 0);
        paintFrost();
        return;
      }
      const isStartReply =
        typeof reply === "string"
          ? ["fit", "fast", "weak", "unsure"].includes(reply)
          : "carried" in reply;
      if (!isStartReply && typeof reply === "string" && startedAt !== null) {
        holdOff(Math.min(60_000, (Date.now() - startedAt - 500) * 4));
        startedAt = null;
      }
      if (typeof reply !== "string" && "carried" in reply) {
        carried = reply.carried;
        partedAt = Date.now();
        finish();
        return;
      }
      if (isStopped && (typeof reply !== "string" || ["drawn", "unfit", "fit"].includes(reply)))
        return;
      if (typeof reply !== "string") {
        drawn = reply;
        sendUnderlay();
        return;
      }
      switch (reply) {
        case "drawn":
          canvas.style.opacity = isUnfit ? "" : "1";
          drawnAt = Date.now();
          return;
        case "unfit":
          isUnfit = true;
          unfitAt = Date.now();
          canvas.style.opacity = "";
          closeFrost();
          sendStage();
          return;
        case "fit":
          if (isUnfit) {
            isUnfit = false;
            sendUnderlay();
          }
          return;
        case "fast":
        case "weak":
          gpu = reply;
          return;
        case "unsure":
          if (gpu === undefined || gpu === reply) gpu = unsureTries > 0 ? reply : "weak";
          asksGpu = true;
          unsureAfter = Date.now() + UNSURE_RETRY_MS;
          return;
        case "flash":
        case "slow":
        case "lost":
          restAll(REST_MS[reply]);
          carried = undefined;
          console.warn(
            `backdrop shader: stopped because ${STOPPED_BECAUSE[reply]}, so its Svg shows. No shader starts for at least ${REST_MS[reply] / 1000} s. After that, change its code or reopen the session to play it again.`,
          );
          canvas.style.opacity = "";
          finish();
          return;
        case "refused":
          canvas.style.opacity = "";
          finish();
          return;
      }
    };

    const onImage = () => {
      sendStage();
      sendUnderlay();
    };
    const onMotion = () => {
      if (motion.matches) {
        canvas.style.opacity = "";
        finish();
      }
    };
    let stopPointers: (() => void) | undefined;

    const start = async () => {
      await parting;
      if (isStopped) return;
      if (isResting()) return finish();
      if (Date.now() < restUntil) {
        startTimer = setTimeout(() => void start().catch(finish), restUntil - Date.now());
        return;
      }
      if (Date.now() - partedAt > 60_000) carried = undefined;
      startedAt = Date.now();
      host.append(canvas);
      const shaderIr: unknown = JSON.parse(scene);
      const shader = { ir: shaderIr, values: currentValues() };
      if (typeof canvas.transferControlToOffscreen === "function" && typeof Worker === "function") {
        const offscreen = canvas.transferControlToOffscreen();
        const own = new Worker(new URL("./shader.worker.ts", import.meta.url), {
          type: "module",
          name: "backdrop",
        });
        worker = own;
        own.addEventListener("message", (event: MessageEvent<EngineReply>) => onReply(event.data));
        own.addEventListener("error", () => onReply("lost"));
        postRef.current = (message, transfer = []) => own.postMessage(message, transfer);
        post({ kind: "start", canvas: offscreen, shader, gpu, carried, isFrosted }, [offscreen]);
      } else {
        const engine = createBackdropEngine((reply) => queueMicrotask(() => onReply(reply)));
        postRef.current = (message) => engine(message);
        post({ kind: "start", canvas, shader, gpu, carried, isFrosted });
      }
      addEventListener("blur", forget);
      document.addEventListener("visibilitychange", forget);
      addEventListener("pagehide", forget);
      image.addEventListener("load", onImage);
      stopPointers = trackPointers(host, post, click);
      sendStage();
      if (image.complete) sendUnderlay();
      // As Desktop's `je`: a moving Svg is pictured again every other frame while it plays.
      let isOddFrame = false;
      const repicture = () => {
        isOddFrame = !isOddFrame;
        if (!isOddFrame && !isPaused) sendUnderlay();
        movingFrame = requestAnimationFrame(repicture);
      };
      if (isMoving) movingFrame = requestAnimationFrame(repicture);
    };

    motion.addEventListener("change", onMotion);
    let startTimer = setTimeout(() => void start().catch(finish), START_MS);
    const stageTimer = setInterval(() => {
      if (worker !== null || postRef.current !== null) sendStage();
      if (frost !== null) paintFrost();
    }, 250);

    return () => {
      if (postRef.current === null) return finish();
      stop();
      // The next engine starts once this one hands over what it carries, or gives up.
      const parted = new Promise<void>((resolve) => {
        const timeout = setTimeout(() => onReply("slow"), 10_000);
        finishParting = () => {
          clearTimeout(timeout);
          resolve();
        };
      });
      parting = Promise.all([parting, parted]).then(() => undefined);
      post({ kind: "part" });
    };
  }, [scene, isMoving]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Hands the running engine new values; it eases to them without restarting.
  useEffect(() => {
    const next: unknown = JSON.parse(valuesKey);
    postRef.current?.({
      kind: "values",
      values: Array.isArray(next) ? next.filter((value) => typeof value === "number") : undefined,
    });
  }, [valuesKey]);

  return (
    <div ref={hostRef} className="pointer-events-none absolute inset-0 overflow-hidden">
      <img
        ref={imageRef}
        src={svgUrl(svg.source)}
        alt={svg.alt}
        draggable={false}
        className={`absolute inset-0 size-full object-cover${isSvgHidden ? " opacity-0" : ""}`}
      />
    </div>
  );
}

// Pointers anywhere on the page, in points from the backdrop's corner; presses on the bare
// backdrop also click it.
function trackPointers(
  host: HTMLElement,
  post: (message: EngineMessage) => void,
  click: (x: number, y: number) => void,
) {
  const abort = new AbortController();
  const options = { capture: true, passive: true, signal: abort.signal };
  const moved = new Map<number, PointerEvent>();
  let frame: number | null = null;
  let pressed: PointerEvent | null = null;
  let clickedAt = -Infinity;
  const point = (event: PointerEvent) => {
    const rect = host.getBoundingClientRect();
    const over = isOverApp(event.target, host);
    post({
      kind: "point",
      id: event.pointerId,
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      isPressed: event.buttons === 1,
      isOverApp: over,
    });
    return over;
  };
  addEventListener(
    "pointermove",
    (event) => {
      moved.set(event.pointerId, event);
      frame ??= requestAnimationFrame(() => {
        frame = null;
        moved.forEach(point);
        moved.clear();
      });
    },
    options,
  );
  addEventListener(
    "pointerdown",
    (event) => {
      moved.delete(event.pointerId);
      const over = point(event);
      pressed =
        !over &&
        event.isTrusted &&
        event.isPrimary &&
        event.button === 0 &&
        getSelection()?.isCollapsed !== false
          ? event
          : null;
    },
    options,
  );
  const lift = (event: PointerEvent) => {
    const down = pressed;
    const rect = host.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    pressed = null;
    moved.delete(event.pointerId);
    post({ kind: "lift", id: event.pointerId });
    if (
      event.type === "pointerup" &&
      down?.pointerId === event.pointerId &&
      event.timeStamp - down.timeStamp <= 400 &&
      event.timeStamp - clickedAt >= 500 &&
      Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) <= 8 &&
      Math.min(x, y) >= 0 &&
      Math.max(x, y) <= 1
    ) {
      clickedAt = event.timeStamp;
      click(Math.round(x * 64) / 64, Math.round(y * 64) / 64);
    }
  };
  addEventListener("pointerup", lift, options);
  addEventListener("pointercancel", lift, options);
  addEventListener("blur", () => post({ kind: "lift", id: undefined }), { signal: abort.signal });
  return () => {
    abort.abort();
    if (frame !== null) cancelAnimationFrame(frame);
  };
}
