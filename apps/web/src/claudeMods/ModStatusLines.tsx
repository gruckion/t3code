import type { ModUiStatusLine } from "@t3tools/contracts/modUi";
import { useGT } from "gt-react";
import { useLayoutEffect, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "~/components/ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { observeResize } from "~/lib/observeResize";

/*
 * Ported from Claude Desktop 7.37095.0 (c2719cf1b `Cg`, `ug`, `lg`, `og`, `sg`, `cg`, `yg`,
 * `_g`): the mods' status lines in the composer footer. When they do not fit, the first ones
 * that do show cut to 32ch and a `+n` button opens the whole list.
 */

interface Fit {
  readonly shown: number;
  readonly isCapped: boolean;
}

const gapOf = (element: Element) => Number.parseFloat(getComputedStyle(element).columnGap) || 0;

/** Every line at full width, as the hidden measuring copy lays them out (`cg`). */
function fullWidth(lines: ReadonlyArray<Element>, gap: number): number {
  return lines.reduce((total, line, index) => {
    const [plugin, text] = Array.from(line.children);
    const textWidth =
      text?.firstElementChild instanceof HTMLElement
        ? text.firstElementChild.offsetWidth
        : text instanceof HTMLElement
          ? text.offsetWidth
          : 0;
    return (
      total +
      (index > 0 ? gap : 0) +
      (plugin instanceof HTMLElement ? plugin.offsetWidth : 0) +
      gapOf(line) +
      textWidth
    );
  }, 0);
}

/** A line's width when its text is cut to at most 96px (`sg`). */
function cutWidth(line: HTMLElement): number {
  const [plugin, text] = Array.from(line.children);
  return plugin instanceof HTMLElement && text instanceof HTMLElement
    ? plugin.offsetWidth + gapOf(line) + Math.min(text.offsetWidth, 96)
    : line.offsetWidth;
}

/** How many lines fit before the `+n` button's 40px (`og`). */
function linesThatFit(
  width: number,
  lines: ReadonlyArray<{ readonly whole: number; readonly cut: number }>,
  gap: number,
): number {
  const total = lines.reduce((sum, line, index) => sum + (index > 0 ? gap : 0) + line.whole, 0);
  if (total <= width + 1) return lines.length;
  const room = width - 40;
  let used = 0;
  let count = 0;
  for (const line of lines) {
    const start = used + (count > 0 ? gap : 0);
    if (start + line.whole <= room) {
      used = start + line.whole;
      count += 1;
    } else {
      if (count > 0 && start + line.cut <= room) count += 1;
      break;
    }
  }
  return Math.max(1, Math.min(count, lines.length - 1));
}

/** `lg`: all lines when they fit, else as many as fit at the 32ch cap. */
function fitOf(strip: HTMLElement, measure: HTMLElement): Fit {
  const lines = Array.from(measure.children);
  const gap = gapOf(measure);
  if (fullWidth(lines, gap) <= strip.clientWidth + 1)
    return { shown: lines.length, isCapped: false };
  const shownLines = Array.from(measure.parentElement?.children ?? []).filter(
    (line): line is HTMLElement => line instanceof HTMLElement && line !== measure,
  );
  return {
    shown:
      measure.scrollWidth <= strip.clientWidth + 1
        ? lines.length
        : linesThatFit(
            strip.clientWidth,
            shownLines.map((line) => ({ whole: line.offsetWidth, cut: cutWidth(line) })),
            gap,
          ),
    isCapped: true,
  };
}

function StatusLine(props: { readonly line: ModUiStatusLine; readonly isCapped: boolean }) {
  const { line, isCapped } = props;
  const ref = useRef<HTMLSpanElement>(null);
  const [isCut, setCut] = useState(false);
  const body = (
    <span
      ref={ref}
      className="flex min-w-0 items-baseline gap-1 overflow-hidden"
      data-engine-status-line={line.plugin}
      onPointerEnter={() => {
        const element = ref.current;
        setCut(
          element !== null &&
            [element, ...Array.from(element.children)].some(
              (part) => part.scrollWidth > part.clientWidth,
            ),
        );
      }}
    >
      <span className="min-w-0 shrink-[0.001] truncate text-xs" data-engine-status-plugin="">
        {line.plugin}
      </span>
      <span
        className={`min-w-0 shrink-[100] truncate ${isCapped ? "max-w-[32ch]" : ""}`}
        data-engine-status-text=""
      >
        {line.text}
      </span>
    </span>
  );
  // A cut line shows itself whole in a tooltip (`yg`).
  return (
    <Tooltip>
      <TooltipTrigger render={body} />
      {isCut ? <TooltipPopup side="top">{`${line.plugin}: ${line.text}`}</TooltipPopup> : null}
    </Tooltip>
  );
}

function MoreStatusLines(props: {
  readonly lines: ReadonlyArray<ModUiStatusLine>;
  readonly rest: number;
}) {
  const gt = useGT();
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="ghost" size="xs" className="shrink-0" data-engine-status-more="" />
        }
      >
        {`+${props.rest}`}
        <span className="sr-only">
          {" "}
          {props.rest === 1 ? gt`more plugin status line` : gt`more plugin status lines`}
        </span>
      </PopoverTrigger>
      <PopoverPopup side="top" align="end" className="w-80">
        <PopoverTitle>{gt`Plugin status lines`}</PopoverTitle>
        <ul className="mt-1 flex flex-col gap-1 text-xs" data-engine-status-all="">
          {props.lines.map((line) => (
            <li key={line.plugin} className="flex items-baseline gap-1">
              <span className="shrink-0 text-xs text-muted-foreground">{line.plugin}</span>
              <span className="min-w-0 [overflow-wrap:anywhere]">{line.text}</span>
            </li>
          ))}
        </ul>
      </PopoverPopup>
    </Popover>
  );
}

export function ModStatusLines(props: { readonly lines: ReadonlyArray<ModUiStatusLine> }) {
  const { lines } = props;
  const stripRef = useRef<HTMLSpanElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const [fit, setFit] = useState<Fit>({ shown: lines.length, isCapped: false });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Measures the footer and the lines' full widths in the DOM to choose how many fit.
  useLayoutEffect(() => {
    const strip = stripRef.current;
    const measure = measureRef.current;
    if (strip === null || measure === null) {
      setFit({ shown: lines.length, isCapped: false });
      return undefined;
    }
    const update = () => {
      const next = fitOf(strip, measure);
      setFit((current) =>
        current.shown === next.shown && current.isCapped === next.isCapped ? current : next,
      );
    };
    update();
    return observeResize([strip, measure], update);
  }, [lines.length]);
  if (lines.length === 0) return null;
  const shown = lines.slice(0, Math.min(fit.shown, lines.length));
  const rest = lines.length - shown.length;
  return (
    <span
      ref={stripRef}
      data-engine-status-lines=""
      className="flex min-w-0 flex-1 items-center justify-end gap-2 mod-status-lines"
    >
      <span className="relative flex min-w-0 items-center justify-end gap-2 overflow-hidden">
        <span
          ref={measureRef}
          aria-hidden
          className="pointer-events-none invisible absolute inset-y-0 start-0 flex items-center gap-2 whitespace-nowrap"
        >
          {lines.map((line) => (
            <span key={line.plugin} className="flex items-baseline gap-1">
              <span className="text-xs">{line.plugin}</span>
              <span className="max-w-[32ch] overflow-hidden">
                <span className="inline-block">{line.text}</span>
              </span>
            </span>
          ))}
        </span>
        {shown.map((line) => (
          <StatusLine key={line.plugin} line={line} isCapped={fit.isCapped} />
        ))}
      </span>
      {rest > 0 ? <MoreStatusLines lines={lines} rest={rest} /> : null}
    </span>
  );
}
