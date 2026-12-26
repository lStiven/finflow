/**
 * What each block of Reportes looks like before its figures: the drawing it is
 * about to be, in outline, with a light running along it.
 */

import type { CSSProperties } from "react";
import { cn } from "@/lib/cn";

function Bone({ className }: { className: string }) {
  return <div className={cn("shimmer rounded-lg bg-surface-raised", className)} />;
}

/** Fixed heights: a drawing that moved each time would say there is data. */
const WAVE =
  "M0 88 C 20 84 28 70 48 68 S 84 60 100 48 S 138 44 156 34 S 196 24 220 22 S 268 12 300 8";
const PAIRS = [
  [0.7, 0.52],
  [0.62, 0.74],
  [0.8, 0.58],
  [0.66, 0.6],
  [0.74, 0.5],
  [0.42, 0.66],
] as const;
const ROWS = ["w-28", "w-20", "w-24", "w-16", "w-24", "w-20"];

const waved = (index: number) => ({ "--wave": index }) as CSSProperties;

export function StandingSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <Bone className="h-5 w-24" />
        <Bone className="mt-2 h-11 w-56" />
        <Bone className="mt-2 h-4 w-64 max-w-full" />
      </div>
      <div className="relative h-44 overflow-hidden sm:h-56">
        <svg
          viewBox="0 0 300 96"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full"
          role="presentation"
        >
          <path
            d={`${WAVE} V 96 H 0 Z`}
            fill="var(--color-surface-raised)"
            opacity="0.5"
          />
          <path
            d={WAVE}
            fill="none"
            stroke="var(--color-line)"
            strokeWidth="2.5"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {/* The same line lit, seen through a window that travels along it. */}
        <div className="wave-window absolute inset-0 overflow-hidden">
          <svg
            viewBox="0 0 300 96"
            preserveAspectRatio="none"
            className="wave-still absolute inset-0 size-full"
            role="presentation"
          >
            <path
              d={WAVE}
              fill="none"
              stroke="var(--color-accent)"
              strokeWidth="2.5"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </div>
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        {[0, 1, 2].map((fact) => (
          <Bone key={fact} className="h-9" />
        ))}
      </div>
    </div>
  );
}

/** The three pills and the dates under them. */
export function FiltersSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-2">
        {["w-32", "w-44", "w-48"].map((width) => (
          <Bone key={width} className={cn("h-11 rounded-full sm:h-9", width)} />
        ))}
      </div>
      <Bone className="h-5 w-28" />
    </div>
  );
}

export function RingSkeleton() {
  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row">
      <div className="breathe size-52 shrink-0 lg:size-72 rounded-full border-[1.75rem] border-surface-raised" />
      <RowsSkeleton className="w-full flex-1" />
    </div>
  );
}

export function RowsSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      {ROWS.map((width, index) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: six fixed placeholders
          key={index}
          className="breathe flex h-13 flex-col justify-center gap-2.5"
          style={waved(index)}
        >
          <div className="flex justify-between">
            <div className={cn("h-3.5 rounded bg-surface-raised", width)} />
            <div className="h-3.5 w-20 rounded bg-surface-raised" />
          </div>
          <div
            className="h-1.5 rounded-full bg-surface-raised"
            style={{ width: `${100 - index * 14}%` }}
          />
        </div>
      ))}
    </div>
  );
}

export function CalendarSkeleton() {
  return (
    <div className="grid grid-cols-7 gap-1 lg:w-1/2">
      {Array.from({ length: 35 }, (_, index) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: five fixed weeks
          key={index}
          className="breathe h-11 rounded-lg bg-surface-raised"
          style={waved(index % 7)}
        />
      ))}
    </div>
  );
}

export function CashSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Bone className="h-5 w-32" />
      <div className="flex h-44 items-end border-line border-b">
        {PAIRS.map((pair, index) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: six fixed placeholders
            key={index}
            className="flex h-full flex-1 items-end justify-center gap-1"
          >
            {pair.map((height, side) => (
              <div
                key={height}
                className="breathe w-1/4 max-w-5 rounded-t-sm bg-surface-raised"
                style={{ height: `${height * 100}%`, ...waved(index + side * 0.5) }}
              />
            ))}
          </div>
        ))}
      </div>
      <Bone className="h-5 w-56 max-w-full" />
    </div>
  );
}

export function ChangesSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Bone className="h-5 w-28" />
      {[0, 1, 2, 3].map((row) => (
        <div
          key={row}
          className="breathe flex flex-col gap-2.5 py-2"
          style={waved(row)}
        >
          <div className="h-4 w-4/5 rounded bg-surface-raised" />
          <div className="mx-auto h-1.5 w-1/2 rounded-full bg-surface-raised" />
        </div>
      ))}
    </div>
  );
}
