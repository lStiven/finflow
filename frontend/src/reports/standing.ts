/**
 * What the main card says: one figure, what it is measured against, and the
 * drawing under it.
 *
 * Two questions share the card. A stretch followed day by day asks «¿cómo
 * voy?» and is held up against the days before it; several months ask what a
 * normal one costs. Everything here is worked out from the same reads the
 * rest of the screen uses, so no two figures can come from different windows.
 */

import type { Allowance, BillsView, Summary } from "@/api/queries";
import {
  currentMonthKey,
  dayStringOf,
  formatMonthKey,
  monthKeyMinus,
  monthKeyOf,
  monthRange,
} from "@/lib/dates";
import { averageOf, sumOf } from "@/lib/money";
import { describeWhen, type Range, reportingNow } from "@/lib/periods";
import {
  type Day,
  daysInMonth,
  daysOf,
  isWholeMonth,
  type Lines,
  linesOf,
} from "@/reports/days";
import {
  type BillScope,
  type Estimate,
  estimateClose,
  fixedIn,
  openBills,
} from "@/reports/estimate";
import { type Month, monthsOf, normalMonth } from "@/reports/months";
import { figures, type View } from "@/reports/shape";

const DAY = 86_400;
/** Days into a stretch by which somebody already here has moved money. */
const SETTLED_DAYS = 5;

/** «2026-11» → «noviembre». */
export function monthName(key: string): string {
  return formatMonthKey(key).split(" ")[0] ?? key;
}

/** The days that fall inside a window. */
export function within(days: readonly Day[], { from, to }: Range): Day[] {
  const first = dayStringOf(from);
  const last = dayStringOf(to - 1);
  return days.filter(({ day }) => day >= first && day <= last);
}

export type Coverage = "whole" | "partial" | "none";

/** How much of a window somebody already had Finflow for. */
export function coverageOf(days: readonly Day[], { from, to }: Range): Coverage {
  const first = days[0]?.day;
  if (first === undefined || first > dayStringOf(to - 1)) return "none";
  return first <= dayStringOf(from + (SETTLED_DAYS - 1) * DAY) ? "whole" : "partial";
}

export type RunStanding = {
  kind: "run";
  title: string;
  spent: string;
  incoming: string;
  /** What it is measured against, or null with nothing before. */
  previous: string | null;
  /** «que en noviembre a esta altura», after an amount. */
  than: string;
  /** The same, in a sentence that does not need the «a esta altura». */
  reference: string;
  /** Which of the view's windows count, by position. */
  compared: number[];
  /** First day there is data for, when the comparison is missing days. */
  since: string | null;
  lines: Lines;
  nameNow: string;
  nameBefore: string;
  estimate: Estimate | null;
  /** Why there is no estimate, when the answer is «todavía no». */
  waiting: "early" | "history" | null;
};

export type MonthsStanding = {
  kind: "months";
  title: string;
  spent: string;
  incoming: string;
  months: Month[];
  /** The average of the closed ones, or null with none. */
  normal: string | null;
  over: Month[];
  /** The month being lived, when the period reaches it. */
  running: Month | null;
  estimate: Estimate | null;
};

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function scopeOf(view: View): BillScope {
  return { currency: view.currency, accountId: view.accountId };
}

/**
 * The bills, or null when they cannot answer for this view.
 *
 * A bill may be declared with no account. With one account chosen, whether it
 * was paid from there is unknown, and its rent would pass for daily spending.
 */
export function usableBills(bills: BillsView | null, view: View): BillsView | null {
  if (bills === null || view.accountId === undefined) return bills;
  const unknown = bills.bills.some(
    (bill) =>
      bill.direction === "outgoing" &&
      bill.currency === view.currency &&
      bill.account_id === null,
  );
  return unknown ? null : bills;
}

function estimateFor(
  view: View,
  month: string,
  days: readonly Day[],
  spent: string,
  bills: BillsView | null,
): Estimate | null {
  const window = monthRange(month);
  if (bills === null || window === null) return null;
  const now = reportingNow();
  const today = dayStringOf(now - 1);
  const range = { from: window.from, to: Math.min(window.to, now) };

  return estimateClose({
    spent,
    fixed: fixedIn(bills, range, scopeOf(view), spent),
    ...openBills(bills, month, today, scopeOf(view)),
    day: Number(today.slice(8)),
    monthDays: daysInMonth(month),
    currency: view.currency,
    wholeMonthBefore: isWholeMonth(days, monthKeyMinus(month, 1)),
  });
}

/** One stretch, day by day. */
export function runStanding(
  view: View,
  reads: { days: Summary; earlier: readonly Summary[]; bills: BillsView | null },
): RunStanding {
  const { range, month, running, windows, currency } = view;
  const days = daysOf(reads.days, currency);
  const lived = within(days, range);
  const spent = sumOf(lived.map((day) => day.outgoing)) ?? "0";
  const incoming = sumOf(lived.map((day) => day.incoming)) ?? "0";

  /*
   * One month before is compared even when it began half way, as Resumen does,
   * and the card says since when there is data. An average of such months
   * would only be a lower number with no explanation, so those are left out.
   */
  const coverage = windows.map((window) => coverageOf(days, window));
  const compared = windows.flatMap((_, index) =>
    windows.length === 1
      ? coverage[index] === "none"
        ? []
        : [index]
      : coverage[index] === "whole"
        ? [index]
        : [],
  );
  const amounts = compared.map(
    (index) => figures(reads.earlier[index]?.totals, currency)?.outgoing ?? "0",
  );
  const previous = averageOf(amounts);

  const only = compared.length === 1 ? windows[compared[0] ?? 0] : undefined;
  const nameBefore = only
    ? month
      ? capital(monthName(monthKeyOf(only.from)))
      : "El periodo anterior"
    : `Promedio de ${compared.length} meses`;
  const reference = only
    ? month
      ? `que en ${monthName(monthKeyOf(only.from))}`
      : `que ${describeWhen(only)}`
    : `que tu promedio de ${compared.length} meses`;

  const until = Math.min(range.to, reportingNow());
  const count = (from: number, to: number) =>
    Math.max(1, Math.round((to - from) / DAY + 0.49));
  const length = month ? daysInMonth(month) : count(range.from, range.to);

  const estimate =
    month && running ? estimateFor(view, month, days, spent, reads.bills) : null;

  return {
    kind: "run",
    title: month
      ? running
        ? "¿Cómo voy?"
        : `¿Cómo cerró ${monthName(month)}?`
      : "¿Cuánto gasté?",
    spent,
    incoming,
    previous,
    than: running && month ? `${reference} a esta altura` : reference,
    reference,
    compared,
    since:
      compared.length > 0 && coverage[compared[0] ?? 0] === "partial"
        ? (days[0]?.day ?? null)
        : null,
    lines: linesOf({
      days,
      from: dayStringOf(range.from),
      lived: Math.min(length, count(range.from, until)),
      length,
      earlier: compared.flatMap((index) => {
        const window = windows[index];
        if (!window) return [];
        return {
          from: dayStringOf(window.from),
          length: month ? daysInMonth(monthKeyOf(window.from)) : length,
        };
      }),
      beforeNow: previous,
    }),
    nameNow: month ? capital(monthName(month)) : "Estas fechas",
    nameBefore,
    estimate,
    waiting:
      month && running && estimate === null && reads.bills !== null
        ? isWholeMonth(days, monthKeyMinus(month, 1))
          ? "early"
          : "history"
        : null,
  };
}

/** Several months, one column each. */
export function monthsStanding(
  view: View,
  reads: { days: Summary; bills: BillsView | null },
): MonthsStanding {
  const { range, currency } = view;
  const days = daysOf(reads.days, currency);
  const spentDays = within(days, range);
  const thisMonth = currentMonthKey();
  const months = monthsOf({
    range,
    spent: spentDays,
    lived: days,
    bills: reads.bills,
    scope: scopeOf(view),
    thisMonth,
  });
  const { amount, over } = normalMonth(months);
  const running = months.find((month) => month.key === thisMonth) ?? null;
  const fromStart =
    running !== null && range.from <= (monthRange(thisMonth)?.from ?? 0);

  return {
    kind: "months",
    title: amount === null ? "¿Cuánto gasté?" : "¿Cuánto cuesta un mes normal?",
    spent: sumOf(spentDays.map((day) => day.outgoing)) ?? "0",
    incoming: sumOf(spentDays.map((day) => day.incoming)) ?? "0",
    months,
    normal: amount,
    over,
    running,
    estimate:
      running && fromStart && view.running
        ? estimateFor(view, thisMonth, days, running.total, reads.bills)
        : null,
  };
}

export type Comparison = {
  now: Range;
  /** One window, which may hold several months in a row. */
  before: Range;
  /** How many months it holds. */
  stretches: number;
  title: string;
  reference: string;
};

/**
 * Over several months, what changed is asked of the last one that closed: the
 * one being lived is not whole, and all of them together have no «before».
 */
export function closedComparison(over: readonly Month[]): Comparison | null {
  const last = over.at(-1);
  const first = over[0];
  const beforeLast = over.at(-2);
  if (!last || !first || !beforeLast) return null;
  const now = monthRange(last.key);
  const from = monthRange(first.key)?.from;
  const to = monthRange(beforeLast.key)?.to;
  if (!now || from === undefined || to === undefined) return null;

  const stretches = over.length - 1;
  return {
    now,
    before: { from, to },
    stretches,
    title: `Qué cambió en ${monthName(last.key)}`,
    reference:
      stretches === 1
        ? `que en ${monthName(first.key)}`
        : `que el promedio de los ${stretches} meses anteriores`,
  };
}

/** The plan answers for this month, every account and its own currency. */
export function allowanceFor(
  allowance: Allowance | null,
  view: View,
): Allowance | null {
  return allowance !== null &&
    view.month !== null &&
    view.running &&
    view.accountId === undefined &&
    allowance.currency === view.currency
    ? allowance
    : null;
}
