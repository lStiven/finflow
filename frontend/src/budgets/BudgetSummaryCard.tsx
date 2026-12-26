/**
 * The caps, in one line, low on the dashboard.
 *
 * Deliberately *not* the breakdown. The summary screen answers four questions
 * — cuánto tengo, cuánto entró, cuánto gasté, cuánto debo — and a second
 * category-by-category table below them would bury all four. What belongs here
 * is the one sentence somebody would want without opening anything: **how many
 * of my ceilings are still fine, and is any of them past**. The rest is a tap
 * away.
 *
 * Absent until something is declared, like the allowance card and for the same
 * reason: «no has puesto ningún tope» and «todos tus topes están en cero» are
 * different things, and a card showing zeros says the wrong one.
 *
 * It counts caps and never adds their money. Two caps can watch the same
 * spending, so their sum is a figure nobody spent; it used to say 1.680.000 in
 * a month of 900.000. The counts come from the server already tallied, so this
 * card and the screen it links to cannot disagree.
 */

import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Target } from "lucide-react";
import type { CSSProperties } from "react";
import { type BudgetState, budgetsQuery } from "@/api/queries";
import { allCaps, hasCaps, tallyLine } from "@/budgets/progress";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/cn";

/** The same three as the budgets screen, and they have to stay the same. */
const BARS: Record<BudgetState, string> = {
  ok: "bg-incoming/70",
  warning: "bg-warn",
  over: "bg-outgoing/80",
};

export function BudgetSummaryCard() {
  // Read rather than suspended, and the route prefetches it, so this is
  // normally a cache hit with no flash. What the plain query buys is the bad
  // day: a 5xx here leaves the card out instead of taking the whole dashboard
  // down with it.
  const { data: view } = useQuery(budgetsQuery());

  if (!view || !hasCaps(view.totals)) return null;
  const caps = allCaps(view.totals);

  return (
    <Card glow="violet" lift={false} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-medium">
          <Target className="size-4 text-violet" aria-hidden />
          Presupuestos
        </h2>
        <Link
          to="/presupuestos"
          className="press flex min-h-11 items-center gap-1 rounded-lg border border-line px-3 text-muted text-xs hover:border-accent/40 hover:text-text sm:min-h-9"
        >
          Ver todos
          <ChevronRight className="size-3" />
        </Link>
      </div>

      <div className="flex flex-col gap-2.5">
        <p className="text-sm">{tallyLine(caps)}</p>
        {/* One piece per cap, in the order the words say them. */}
        <div aria-hidden className="flex gap-1">
          {caps.map((state, index) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: one piece per cap, told apart by nothing else
              key={index}
              className={cn("share-bar h-1.5 flex-1 rounded-full", BARS[state])}
              style={{ "--share": 1 } as CSSProperties}
            />
          ))}
        </div>
      </div>
    </Card>
  );
}
