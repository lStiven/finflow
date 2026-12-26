import { useEffect, useRef, useState } from "react";
import type { Bill, BillsSettlement, BillsView } from "@/api/queries";
import { AttentionTray } from "@/bills/AttentionTray";
import { MonthSkeleton, SummarySkeleton } from "@/bills/BillsSkeleton";
import { MonthLine } from "@/bills/MonthLine";
import { MonthSummary } from "@/bills/MonthSummary";
import {
  capitalized,
  changesBetween,
  isMonthPaid,
  monthName,
  nextUp,
  readMonth,
} from "@/bills/month";
import { Card } from "@/components/ui/Card";
import { SuccessMark } from "@/components/ui/SuccessMark";
import { cn } from "@/lib/cn";
import { formatIsoDayMonth } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { useFlip } from "@/lib/useFlip";
import { useReducedMotion } from "@/lib/useReducedMotion";

/** A charge that has just changed places because of something done here. */
type Fresh = { key: string; settled: boolean; party: boolean };

/** `--time-card` and `--ease-settle`: this one is animated from JavaScript. */
const SLIDE = { duration: 560, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" };
const NOTHING: ReadonlySet<string> = new Set();

/**
 * One month: what it still costs, what needs an answer, and its days.
 *
 * One column of cards that share their edges: the figure, what is being asked,
 * the days. The figure stays put while another month is on its way and rolls
 * from one to the next instead of starting over.
 */
export function MonthView({
  view,
  month,
  ...rest
}: {
  /** Undefined while the month asked for has not arrived. */
  view: BillsView | undefined;
  month: string;
} & Omit<BodyProps, "view" | "month" | "from">) {
  const [totals, setTotals] = useState(view?.totals);
  if (view && view.totals !== totals) setTotals(view.totals);
  const from = useDirection(month);

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <Card lift={false} aria-busy={!view} className="px-4 py-4 sm:px-6 sm:py-5">
        {totals ? (
          <div className={cn("press", view ? "opacity-100" : "opacity-45")}>
            <MonthSummary totals={totals} />
          </div>
        ) : (
          <SummarySkeleton />
        )}
      </Card>

      {view ? (
        <MonthBody key={month} view={view} month={month} from={from} {...rest} />
      ) : (
        <Card lift={false} className="px-4 py-4 sm:px-6 sm:py-5">
          <MonthSkeleton />
        </Card>
      )}
    </div>
  );
}

/** Which side something ordered came in from; nothing for the first one. */
export function useDirection(at: string | number): "" | "forward" | "back" {
  const [state, setState] = useState<{
    at: string | number;
    from: "" | "forward" | "back";
  }>({ at, from: "" });

  if (state.at === at) return state.from;
  const from = at > state.at ? "forward" : "back";
  setState({ at, from });

  return from;
}

type BodyProps = {
  view: BillsView;
  month: string;
  current: string;
  today: string;
  settlement: BillsSettlement | undefined;
  answered: ReadonlySet<string>;
  onAnswered: (key: string) => void;
  onMonth: (month: string) => void;
  onEdit: (bill: Bill) => void;
  previousUnanswered: { month: string; count: number } | null;
  from: "" | "forward" | "back";
};

/**
 * What needs an answer, and the days, for a month that is here.
 *
 * It has a single idea of what just happened. When the charges come back
 * different from the last time, whatever was pressed here is followed to its
 * new place: the group it lands in opens, everything slides to where it went,
 * and the focus goes with the row instead of falling off the page. Changes
 * nobody here asked for, a bank's email arriving, only slide.
 */
function MonthBody({
  view,
  month,
  current,
  today,
  settlement,
  answered,
  onAnswered,
  onMonth,
  onEdit,
  previousUnanswered: previous,
  from,
}: BodyProps) {
  const body = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [seen, setSeen] = useState(view);
  const [acting, setActing] = useState<string | null>(null);
  const [fresh, setFresh] = useState<Fresh | null>(null);
  const [arrived, setArrived] = useState(NOTHING);
  const [showDone, setShowDone] = useState(false);
  const [instant, setInstant] = useState(false);

  // While rendering and not in an effect: the group has to be open in the same
  // paint in which the row leaves its old place, or there is nothing to slide to.
  if (seen !== view) {
    setSeen(view);
    const change = changesBetween(seen, view);
    setArrived(change.added.length > 0 ? new Set(change.added) : NOTHING);

    if (acting !== null) {
      const settled = change.settled.includes(acting);
      if (settled || change.reopened.includes(acting)) {
        setFresh({
          key: acting,
          settled,
          party: settled && !isMonthPaid(seen) && isMonthPaid(view),
        });
        setActing(null);
        if (settled) {
          setShowDone(true);
          setInstant(true);
        }
      }
    }
  }

  const { attention, upcoming, done } = readMonth({
    view,
    settlement,
    answered,
    strays: month === current,
  });
  const name = monthName(month, current);
  const paid = isMonthPaid(view);
  const next = paid ? nextUp(view) : null;

  // Whatever changes the order of things on screen, in one string.
  const order = [
    ...attention.map((each) => `!${each.key}`),
    previous ? "previous" : "",
    paid ? "paid" : "",
    ...done.map((each) => `=${each.bill_id}${each.due_on}`),
    ...upcoming.map((each) => `+${each.bill_id}${each.due_on}`),
  ].join("|");
  useFlip(body, order, SLIDE);

  useEffect(() => {
    if (!fresh) return;
    // The last one of the month: what happened is that the month is paid, and
    // following the row would leave that off the top of a phone.
    const row = body.current?.querySelector<HTMLElement>(
      `[data-flip="${fresh.party ? "paid" : CSS.escape(fresh.key)}"]`,
    );
    if (!row) return;
    // Only when the button that was pressed left with its row: somebody who has
    // already moved on keeps the focus where they put it.
    if (document.activeElement === null || document.activeElement === document.body) {
      row.querySelector<HTMLElement>("[data-focus]")?.focus({ preventScroll: true });
    }
    bringIntoView(row, reduced);
  }, [fresh, reduced]);

  const moved = fresh
    ? view.bills.find((bill) => fresh.key.startsWith(`${bill.id}:`))
    : undefined;

  return (
    <div
      ref={body}
      className={cn("flex min-w-0 flex-col gap-4 sm:gap-5", from && `step-in-${from}`)}
    >
      <AttentionTray
        items={attention}
        today={today}
        previous={
          previous
            ? {
                name: monthName(previous.month, current),
                count: previous.count,
                onSee: () => onMonth(previous.month),
                onLater: () => onAnswered(`previous:${previous.month}`),
              }
            : null
        }
        onAct={setActing}
        onAnswered={onAnswered}
        onEdit={onEdit}
      />

      {paid ? (
        <Card
          lift={false}
          data-flip="paid"
          className="flex flex-col items-center gap-3 py-8 text-center"
        >
          <SuccessMark celebrate={fresh?.party ?? false} />
          <p
            tabIndex={-1}
            data-focus
            className="font-semibold text-lg focus:outline-none"
          >
            {capitalized(name)} está pagado
          </p>
          {next ? (
            <p className="text-muted text-sm">
              Lo próximo es {next.bill.name}, el{" "}
              {formatIsoDayMonth(next.occurrence.due_on)}.
            </p>
          ) : null}
        </Card>
      ) : null}

      {view.occurrences.length > 0 ? (
        <MonthLine
          title={`${capitalized(name)}, día a día`}
          upcoming={upcoming}
          done={done}
          bills={view.bills}
          today={today}
          showDone={showDone}
          instant={instant}
          onToggleDone={() => {
            setInstant(false);
            setShowDone((open) => !open);
          }}
          fresh={fresh?.key ?? null}
          arrived={arrived}
          onAct={setActing}
        />
      ) : (
        <p className="text-muted text-sm">
          Ninguna de tus facturas tiene cobros en {name}.
        </p>
      )}

      {/* The same news for somebody who does not see the row move. */}
      <p aria-live="polite" className="sr-only">
        {fresh && moved
          ? `${moved.name}: ${fresh.settled ? "respondida" : "vuelve a estar pendiente"}. Falta por pagar ${view.totals
              .map((each) => formatMoney(each.outstanding, each.currency))
              .join(" y ")}.`
          : ""}
      </p>
    </div>
  );
}

/**
 * Scrolls a row into view by where it is going, not by where a slide is still
 * showing it: `scrollIntoView` believes the transform and stays put.
 */
function bringIntoView(row: HTMLElement, reduced: boolean) {
  let top = 0;
  for (
    let at: HTMLElement | null = row;
    at;
    at = at.offsetParent instanceof HTMLElement ? at.offsetParent : null
  ) {
    top += at.offsetTop;
  }
  // The navigation bar covers the bottom of a phone.
  const room = window.innerHeight - 160;
  if (top >= window.scrollY + 80 && top <= window.scrollY + room) return;
  window.scrollTo({
    top: Math.max(0, top - window.innerHeight / 3),
    behavior: reduced ? "auto" : "smooth",
  });
}
