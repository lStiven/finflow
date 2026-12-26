/**
 * What went out on each day, or on each day of the week.
 *
 * It reads like the chart above it: a finger anywhere picks the nearest day,
 * and the day being read is the one at full strength.
 */

import { type CSSProperties, type ReactNode, useState } from "react";
import { GUTTER, Scrub } from "@/components/charts/Scrub";
import { roundTop } from "@/components/charts/scale";
import { Money } from "@/components/Money";
import { cn } from "@/lib/cn";
import { formatMoney, toChartValue } from "@/lib/money";
import { type Column, restingColumn } from "@/reports/explorer";

export function DayColumns({
  label,
  columns,
  picked,
  currency,
  tone,
  actions,
  className = "h-36",
}: {
  label: string;
  columns: readonly Column[];
  /** The one the screen is filtered by. */
  picked?: string;
  currency: string;
  tone: string;
  /** What can be done with the day being read. */
  actions?: (column: Column) => ReactNode;
  /** How tall the plot is. */
  className?: string;
}) {
  const [touched, setTouched] = useState<number | null>(null);
  const at =
    touched !== null && touched < columns.length
      ? touched
      : restingColumn(columns, picked);
  const ceiling = roundTop(
    Math.max(0, ...columns.map((column) => toChartValue(column.amount))),
  );
  const read = columns[at];
  const describe = (index: number) => {
    const column = columns[index];
    return column ? `${column.full}, ${formatMoney(column.amount, currency)}` : "";
  };

  return (
    <figure className="flex flex-col gap-2">
      <Scrub
        label={label}
        count={Math.max(1, columns.length)}
        at={at}
        // The day stays read when the mouse leaves: the buttons under the
        // chart are about it, and the way to them crosses the edge.
        onMove={(index) => {
          if (index !== null) setTouched(index);
        }}
        describe={describe}
        ceiling={ceiling}
        className={className}
      >
        <div className="pointer-events-none absolute inset-0 flex gap-0.5 overflow-hidden">
          {columns.map((column, index) => (
            <div
              key={column.key}
              className={cn(
                "relative flex-1 transition-opacity duration-150",
                index !== at && "opacity-55",
              )}
            >
              <div className="absolute inset-y-0 left-1/2 w-full max-w-6 -translate-x-1/2">
                <span
                  className={cn("column-part absolute inset-0", tone)}
                  style={
                    {
                      "--size": (toChartValue(column.amount) / ceiling).toFixed(4),
                    } as CSSProperties
                  }
                />
              </div>
            </div>
          ))}
        </div>
      </Scrub>
      <div
        aria-hidden
        className={cn(
          "flex gap-0.5 text-center text-[11px] text-faint tabular",
          GUTTER,
        )}
      >
        {columns.map((column) => (
          <span key={column.key} className="min-w-0 flex-1 whitespace-nowrap">
            {column.label}
          </span>
        ))}
      </div>
      {read ? (
        <div className="flex min-h-11 flex-wrap items-center gap-x-4">
          <p aria-hidden className="flex items-baseline gap-3 text-sm">
            <span className="text-muted">{read.full}</span>
            <Money amount={read.amount} currency={currency} size="sm" />
          </p>
          {actions?.(read)}
        </div>
      ) : null}
    </figure>
  );
}
