/*
 * A mod's `Shader` in a web view: Desktop's shader engine plays the compiled graph over the
 * element's Svg on a WebGL2 canvas, as apps/web/src/claudeMods/shader/ModShader.tsx does on the
 * page. The Svg shows alone until the shader draws, and stays when it cannot play.
 */
import {
  createBackdropEngine,
  type EngineMessage,
  type EngineReply,
} from "@t3tools/client-runtime/mod-shader-engine";

declare global {
  interface Window {
    ReactNativeWebView: { postMessage: (message: string) => void };
  }
}

export interface ModShaderStart {
  readonly ir: unknown;
  readonly values?: ReadonlyArray<number>;
  /** The Svg's markup, already scrubbed by the app. */
  readonly svg: string;
  /** The Svg animates, so the shader reads a fresh picture of it every other frame. */
  readonly isMoving: boolean;
}

const MAX_RATIO = 2;
let send: ((message: EngineMessage) => void) | null = null;
let isStopped = false;

const report = (state: "playing" | "stopped", reason?: string) => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- The native WebView bridge takes one string.
  window.ReactNativeWebView.postMessage(JSON.stringify({ state, reason }));
};

export function values(next: ReadonlyArray<number> | undefined) {
  send?.({ kind: "values", values: next });
}

export function start(config: ModShaderStart) {
  const image = document.createElement("img");
  // Sized to the view, so the Svg's own preserveAspectRatio fits it, not the underlay's stretch.
  const sizeImage = () => {
    const sized = config.svg.replace(/<svg\b([^>]*)>/i, (_tag, attrs: string) => {
      const rest = attrs.replace(/\s(?:width|height)\s*=\s*("[^"]*"|'[^']*')/gi, "");
      return `<svg width="${innerWidth}" height="${innerHeight}"${rest}>`;
    });
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`;
  };
  sizeImage();
  image.setAttribute("style", "position:absolute;inset:0;width:100%;height:100%");
  const canvas = document.createElement("canvas");
  canvas.setAttribute(
    "style",
    "position:absolute;inset:0;width:100%;height:100%;opacity:0;transition:opacity .5s",
  );
  document.body.append(image, canvas);
  const brush = document.createElement("canvas").getContext("2d");
  let drawn: readonly [number, number] = [0, 0];
  let isPictured = false;
  let isPaused = true;
  let frame = 0;

  const stop = (reason: string) => {
    if (isStopped) return;
    isStopped = true;
    cancelAnimationFrame(frame);
    canvas.remove();
    send = null;
    report("stopped", reason);
  };
  const sendUnderlay = () => {
    if (brush === null || !image.complete || image.naturalWidth * drawn[0] <= 0) return;
    brush.canvas.width = Math.ceil(drawn[0]);
    brush.canvas.height = Math.ceil(drawn[1]);
    brush.clearRect(0, 0, brush.canvas.width, brush.canvas.height);
    brush.drawImage(image, 0, 0, brush.canvas.width, brush.canvas.height);
    void createImageBitmap(brush.canvas).then((picture) => {
      send?.({ kind: "underlay", picture, isMoving: config.isMoving });
      isPictured = true;
      sendStage();
    });
  };
  const sendStage = () => {
    const paused = document.visibilityState !== "visible" || !isPictured;
    if (paused !== isPaused) {
      isPaused = paused;
      send?.({ kind: "pause", isPaused: paused });
    }
    send?.({
      kind: "stage",
      stage: {
        width: innerWidth,
        height: innerHeight,
        ratio: Math.min(devicePixelRatio, MAX_RATIO),
        isPictured: image.complete,
        composer: undefined,
        veils: [],
      },
    });
  };
  const onReply = (reply: EngineReply) => {
    if (isStopped || reply instanceof ImageData) return;
    if (typeof reply !== "string") {
      if ("carried" in reply) return;
      drawn = reply;
      sendUnderlay();
      return;
    }
    switch (reply) {
      case "drawn":
        canvas.style.opacity = "1";
        report("playing");
        return;
      case "unfit":
        canvas.style.opacity = "0";
        return;
      case "fit":
        sendUnderlay();
        return;
      case "flash":
      case "slow":
      case "lost":
      case "refused":
        stop(reply);
        return;
    }
  };

  const engine = createBackdropEngine((reply) => queueMicrotask(() => onReply(reply)));
  send = engine;
  engine({
    kind: "start",
    canvas,
    shader: { ir: config.ir, values: config.values },
    gpu: undefined,
    carried: undefined,
    isFrosted: false,
  });
  image.addEventListener("load", () => {
    sendStage();
    sendUnderlay();
  });
  addEventListener("resize", () => {
    sizeImage();
    sendStage();
  });
  document.addEventListener("visibilitychange", sendStage);
  sendStage();
  if (config.isMoving) {
    let isOdd = false;
    const repicture = () => {
      isOdd = !isOdd;
      if (isOdd) sendUnderlay();
      frame = requestAnimationFrame(repicture);
    };
    frame = requestAnimationFrame(repicture);
  }
}
