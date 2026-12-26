/**
 * The plot of a chart you run a finger along.
 *
 * One target as wide as the drawing instead of thirty slivers: a column of a
 * month is eleven pixels on a phone, and nobody lands on it. Pointing, tapping
 * and the arrow keys all move the same reading, so it is a slider to a screen
 * reader, which hears each step in words.
 */

import { type KeyboardEvent, type PointerEvent, type ReactNode, useRef } from "react";
import { compactAmount } from "@/components/charts/scale";
import { cn } from "@/lib/cn";

/** The gutter the scale is written in; whatever lies under a plot takes it too. */
export const GUTTER = "ml-11";

export function Scrub({
  label,
  count,
  at,
  onMove,
  describe,
  ceiling,
  className,
  children,
}: {
  label: string;
  count: number;
  /** The step being read. */
  at: number;
  /** Null when a mouse leaves: the reading goes back to where it rests. */
  onMove: (index: number | null) => void;
  describe: (index: number) => string;
  /** The value at the top, for the scale. */
  ceiling: number;
  className?: string;
  children: ReactNode;
}) {
  const plot = useRef<HTMLDivElement>(null);

  const read = (event: PointerEvent) => {
    const box = plot.current?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    const index = Math.floor(((event.clientX - box.left) / box.width) * count);
    onMove(Math.min(count - 1, Math.max(0, index)));
  };

  const step = (event: KeyboardEvent) => {
    const next = {
      ArrowLeft: at - 1,
      ArrowDown: at - 1,
      ArrowRight: at + 1,
      ArrowUp: at + 1,
      Home: 0,
      End: count - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onMove(Math.min(count - 1, Math.max(0, next)));
  };

  return (
    <div
      ref={plot}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={1}
      aria-valuemax={count}
      aria-valuenow={at + 1}
      aria-valuetext={describe(at)}
      onPointerDown={read}
      onPointerMove={read}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") onMove(null);
      }}
      onKeyDown={step}
      // Up and down still scroll the page; only sideways is the chart's.
      className={cn("relative touch-pan-y select-none rounded-sm", GUTTER, className)}
    >
      {[0, 0.5, 1].map((share) => (
        <span
          key={share}
          aria-hidden
          className="pointer-events-none absolute inset-x-0 border-line border-t"
          style={{ bottom: `${share * 100}%` }}
        >
          <span className="absolute -top-2 right-full mr-2 whitespace-nowrap text-[11px] text-faint leading-4 tabular">
            {compactAmount(ceiling * share)}
          </span>
        </span>
      ))}
      {children}
    </div>
  );
}
