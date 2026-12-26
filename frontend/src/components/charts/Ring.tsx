/**
 * What the total is made of, as slices of a ring with the whole in the middle.
 *
 * It goes beside the list that names every slice with its amount, and is
 * hidden from a screen reader for that reason: the list is the same thing in
 * words. Pointing at either lights up the other.
 */

import { type ReactNode, useId } from "react";
import { toneColor } from "@/components/charts/palette";
import { arcsOf, slicePath } from "@/components/charts/ring";
import { cn } from "@/lib/cn";
import { toChartValue } from "@/lib/money";
import type { Slice } from "@/reports/explorer";

const RING = { outer: 48, inner: 35, gap: 1.2 };

export function Ring({
  slices,
  pointed,
  onPoint,
  onPick,
  children,
}: {
  slices: readonly Slice[];
  /** The key of the slice being read. */
  pointed: string | null;
  onPoint: (key: string | null) => void;
  onPick: (key: string) => void;
  /** What the middle says. */
  children: ReactNode;
}) {
  const id = useId();
  const arcs = arcsOf(slices.map((slice) => toChartValue(slice.amount)));

  return (
    <div aria-hidden className="ring-in relative size-52 shrink-0 lg:size-72">
      <svg viewBox="0 0 100 100" className="size-full" role="presentation">
        <defs>
          <pattern
            id={`${id}-hatch`}
            width="3"
            height="3"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="1.3" height="3" fill="var(--color-surface)" opacity="0.55" />
          </pattern>
          <pattern id={`${id}-dot`} width="3" height="3" patternUnits="userSpaceOnUse">
            <circle
              cx="1.5"
              cy="1.5"
              r="0.7"
              fill="var(--color-surface)"
              opacity="0.6"
            />
          </pattern>
        </defs>
        {slices.map((slice, index) => {
          const arc = arcs[index];
          if (!arc) return null;
          const path = slicePath(arc, RING);
          const pattern = slice.tone.includes("hatched")
            ? "hatch"
            : slice.tone.includes("dotted")
              ? "dot"
              : null;
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: the list beside it has the buttons
            <g
              key={slice.key}
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") onPoint(slice.key);
              }}
              onPointerLeave={() => onPoint(null)}
              onClick={() => onPick(slice.key)}
              className={cn(
                "ring-slice cursor-pointer",
                pointed !== null && pointed !== slice.key && "opacity-35",
                pointed === slice.key && "ring-slice-on",
              )}
            >
              <path d={path} fill={toneColor(slice.tone)} />
              {pattern ? <path d={path} fill={`url(#${id}-${pattern})`} /> : null}
            </g>
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 grid place-content-center px-9 text-center lg:text-lg">
        {children}
      </div>
    </div>
  );
}
