import { useRef, type ReactNode } from "react";

const HOLD_MS = 500;
const MOVE_TOLERANCE_PX = 10;

/** Runs `onHold` for a long press or context menu on `children`, and swallows the click that follows. */
export function HoldAction(props: { onHold: (() => void) | undefined; children: ReactNode }) {
  const { onHold } = props;
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const held = useRef(false);
  const cancel = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  const hold = () => {
    cancel();
    held.current = true;
    onHold?.();
  };
  return (
    <span
      className="contents select-none [-webkit-touch-callout:none]"
      onPointerDownCapture={(event) => {
        cancel();
        held.current = false;
        if (!onHold || !event.isPrimary || event.button !== 0) return;
        const root = event.currentTarget;
        press.current = {
          x: event.clientX,
          y: event.clientY,
          timer: window.setTimeout(() => {
            if (root.isConnected) hold();
          }, HOLD_MS),
        };
      }}
      onPointerMoveCapture={(event) => {
        const start = press.current;
        if (
          start &&
          Math.hypot(event.clientX - start.x, event.clientY - start.y) > MOVE_TOLERANCE_PX
        )
          cancel();
      }}
      onPointerUpCapture={cancel}
      onPointerCancelCapture={cancel}
      onPointerLeave={cancel}
      onContextMenu={(event) => {
        if (!onHold) return;
        event.preventDefault();
        // Android sends this during a long press, often just before the timer.
        if (!held.current) hold();
      }}
      onClickCapture={(event) => {
        // A keyboard click has no detail and never ends a hold.
        if (!held.current || event.detail === 0) return;
        held.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {props.children}
    </span>
  );
}
