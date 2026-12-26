/**
 * The period as a calendar where the days that cost more burn brighter.
 *
 * A calendar and not thirty columns: what somebody recognises in a day is the
 * weekend it fell on or the week the pay came in, and that is where it sits.
 * One stop for the keyboard, and the arrows move through it by day and week.
 */

import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { compactAmount } from "@/components/charts/scale";
import { Money } from "@/components/Money";
import { cn } from "@/lib/cn";
import { formatMoney, isZero, toChartValue } from "@/lib/money";
import { type Cell, type Column, type Heat, restingColumn } from "@/reports/explorer";

const WEEK = ["L", "M", "X", "J", "V", "S", "D"];
/** Of the hue over the surface; the top still leaves the number at 4.5. */
const STRENGTH: Record<Heat, number> = { 0: 0, 1: 16, 2: 30, 3: 44, 4: 58 };

const heatColor = (color: string, heat: Heat) =>
  heat === 0
    ? "var(--color-surface-raised)"
    : `color-mix(in oklab, ${color} ${STRENGTH[heat]}%, var(--color-surface))`;

export function DayCalendar({
  label,
  lead,
  cells,
  picked,
  currency,
  color,
  actions,
}: {
  label: string;
  /** Blank places before the first day. */
  lead: number;
  cells: readonly Cell[];
  /** The one the screen is filtered by. */
  picked?: string;
  currency: string;
  color: string;
  actions?: (column: Column) => ReactNode;
}) {
  const [touched, setTouched] = useState<number | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const lived = cells.filter((cell) => !cell.ahead);
  const at =
    touched !== null && touched < lived.length ? touched : restingColumn(lived, picked);
  const read = lived[at];

  const step = (event: KeyboardEvent) => {
    const next = {
      ArrowLeft: at - 1,
      ArrowRight: at + 1,
      ArrowUp: at - 7,
      ArrowDown: at + 7,
      Home: 0,
      End: lived.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    if (next < 0 || next >= lived.length) return;
    setTouched(next);
    grid.current?.querySelectorAll("button")[next]?.focus();
  };

  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <div aria-hidden className="grid grid-cols-7 text-center text-[11px] text-faint">
        {WEEK.map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a group of days is not a form's fieldset */}
      <div
        ref={grid}
        role="group"
        aria-label={label}
        onKeyDown={step}
        className="grid grid-cols-7"
      >
        {cells.map((cell, index) => {
          const place = index === 0 ? { gridColumnStart: lead + 1 } : undefined;
          return cell.ahead ? (
            <span
              key={cell.key}
              aria-hidden
              style={place}
              className="grid h-11 place-items-center text-faint text-xs tabular sm:h-13"
            >
              {cell.number}
            </span>
          ) : (
            <button
              key={cell.key}
              type="button"
              tabIndex={index === at ? 0 : -1}
              aria-pressed={index === at}
              aria-label={`${cell.full}, ${formatMoney(cell.amount, currency)}`}
              onClick={() => setTouched(index)}
              style={place}
              className="press group/day h-11 p-0.5 sm:h-13"
            >
              <span
                className={cn(
                  "flex h-full flex-col items-center justify-center rounded-lg border text-xs leading-tight tabular",
                  index === at
                    ? "border-text"
                    : "border-transparent group-hover/day:border-muted",
                  isZero(cell.amount) && "text-muted",
                )}
                style={{ backgroundColor: heatColor(color, cell.heat) }}
              >
                {cell.number}
                {isZero(cell.amount) ? null : (
                  <span className="hidden whitespace-nowrap text-[10px] sm:block">
                    {compactAmount(toChartValue(cell.amount))}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4">
        {read ? (
          <div className="flex flex-wrap items-center gap-x-4">
            <p aria-live="polite" className="flex items-baseline gap-3 text-sm">
              <span className="text-muted">{read.full}</span>
              <Money amount={read.amount} currency={currency} size="sm" />
            </p>
            {actions?.(read)}
          </div>
        ) : null}
        <p aria-hidden className="flex items-center gap-1 text-[11px] text-faint">
          Menos
          {([1, 2, 3, 4] as const).map((heat) => (
            <span
              key={heat}
              className="size-3 rounded-sm"
              style={{ backgroundColor: heatColor(color, heat) }}
            />
          ))}
          Más
        </p>
      </div>
    </figure>
  );
}
