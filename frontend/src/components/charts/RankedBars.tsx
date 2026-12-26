/**
 * A ranked list of bars — where the money actually went, biggest first.
 *
 * A ring answers "what share"; this answers "how much, against what it was",
 * which is the question a report exists for. It is also the form that
 * survives close values and long names, both of which a donut loses.
 *
 * It needs no separate table view: every row already carries its label, its
 * amount and its share as text. The bar is the redundant channel here, not
 * the only one.
 */

import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Change } from "@/components/Change";
import { Money } from "@/components/Money";
import { cn } from "@/lib/cn";
import type { CategorySearch } from "@/reports/view";

/** Where a row opens: the movements behind it, or its own report. */
export type RowTarget =
  | { to: "/transacciones"; search: Record<string, unknown> }
  | { to: "/reportes/categoria"; search: CategorySearch };

export type RankedRow = {
  key: string;
  label: string;
  /** The decimal string. Never a float — this one is read, not drawn. */
  amount: string;
  /** Geometry: its share of the largest row, 0 to 1. */
  fill: number;
  /** A `bg-*` token. */
  tone: string;
  /**
   * The same row in the window before. `null` when it was compared and there
   * was nothing; `undefined` when nothing was compared at all — which is not
   * the same thing, and must not read as a fall to zero.
   */
  previous?: string | null;
  /** Absent = nothing can show it. */
  to?: RowTarget;
};

export function RankedBars({
  rows,
  currency,
  empty,
}: {
  rows: RankedRow[];
  currency: string;
  empty: ReactNode;
}) {
  if (rows.length === 0) {
    return <p className="py-6 text-center text-muted text-sm">{empty}</p>;
  }

  const total = rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);

  return (
    <ul className="flex flex-col gap-1">
      {rows.map((row, index) => (
        <li key={row.key}>
          <Row
            row={row}
            currency={currency}
            delay={index * 70}
            share={total > 0 ? (Number(row.amount) || 0) / total : null}
          />
        </li>
      ))}
    </ul>
  );
}

function Row({
  row,
  currency,
  delay,
  share,
}: {
  row: RankedRow;
  currency: string;
  delay: number;
  /** Of everything listed, 0 to 1 — display only, the bar's own length is `fill`. */
  share: number | null;
}) {
  const body = (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 flex-1 truncate text-sm">{row.label}</span>
        {share !== null ? (
          <span className="w-9 shrink-0 text-right text-[11px] text-faint tabular">
            {share < 0.01 ? "<1" : Math.round(share * 100)}%
          </span>
        ) : null}
        <Money amount={row.amount} currency={currency} size="sm" />
      </div>
      {row.previous ? (
        // Spending more is never good news, and every row here is money out.
        <Change
          previous={row.previous}
          current={row.amount}
          currency={currency}
          lowerIsBetter
        />
      ) : null}
      {/*
       * The track is the surface, the fill is the hue. No stroke round
       * either: the gap between rows is what separates them.
       */}
      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-raised transition-transform duration-150 group-hover/row:scale-y-150">
        <div
          className={cn("h-full origin-left rounded-full", row.tone)}
          style={{
            width: `${Math.max(row.fill * 100, 1.5)}%`,
            animation: `grow-from-zero 800ms ${delay}ms cubic-bezier(0.16, 1, 0.3, 1) backwards`,
          }}
        />
      </div>
    </>
  );

  const shell =
    "group/row block rounded-xl px-2 py-2 transition-colors duration-150 hover:bg-surface-raised active:bg-surface-raised";

  if (!row.to) return <div className={cn(shell, "hover:bg-transparent")}>{body}</div>;

  const link = cn(shell, "focus-visible:bg-surface-raised");
  return row.to.to === "/transacciones" ? (
    <Link to={row.to.to} search={row.to.search} className={link}>
      {body}
    </Link>
  ) : (
    <Link to={row.to.to} search={row.to.search} className={link}>
      {body}
    </Link>
  );
}
