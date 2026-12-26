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
import { billWindow } from "@/bills/window";
import {
  currentMonthKey,
  dayStringOf,
  formatIsoDayMonth,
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
  isoDaysBetween,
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
import { figures, isWhole, type View } from "@/reports/shape";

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
  /** What went out on the day picked, when there is one. */
  dayAmount: string | null;
  spent: string;
  /** The part of it that was bills, or null when that cannot be said. */
  fixed: string | null;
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
  /** What went out on the day picked, when there is one. */
  dayAmount: string | null;
  spent: string;
  /** The part of it that was bills, or null when that cannot be said. */
  fixed: string | null;
  incoming: string;
  months: Month[];
  /** The average of the closed ones, or null with none. */
  normal: string | null;
  over: Month[];
  /** The month being lived, when the period reaches it. */
  running: Month | null;
  estimate: Estimate | null;
};

function amountOn(days: readonly Day[], day: string | undefined): string | null {
  if (day === undefined) return null;
  return days.find((each) => each.day === day)?.outgoing ?? "0";
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function scopeOf(view: View): BillScope {
  return {
    currency: view.currency,
    accountId: view.accountId,
    category: view.category,
  };
}

/** The days whose bills are asked for: to the end of this month, for the estimate. */
export function billDays({ range }: View): { from: string; to: string } {
  const end = Math.max(range.to, monthRange(currentMonthKey())?.to ?? range.to);
  return { from: dayStringOf(range.from), to: dayStringOf(end - 1) };
}

/**
 * The bills, or null when they cannot answer for this view.
 *
 * A bill may be declared with no account or no category. With one chosen,
 * whether it belongs there is unknown, and its rent would pass for daily
 * spending. Nor can they be split by merchant. And a stretch longer than the
 * API answers for would show its first months with no bills at all.
 */
export function usableBills(bills: BillsView | null, view: View): BillsView | null {
  if (bills === null || view.merchantId !== undefined) return null;
  const { from, to } = billDays(view);
  if (billWindow(from, to).since > from) return null;
  const unknown = bills.bills.some(
    (bill) =>
      bill.direction === "outgoing" &&
      bill.currency === view.currency &&
      ((view.accountId !== undefined && bill.account_id === null) ||
        (view.category !== undefined && bill.category === null)),
  );
  return unknown ? null : bills;
}

function estimateFor(
  view: View,
  month: string,
  lived: readonly Day[],
  spent: string,
  bills: BillsView | null,
): Estimate | null {
  const window = monthRange(month);
  if (bills === null || window === null || view.day !== undefined) return null;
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
    wholeMonthBefore: isWholeMonth(lived, monthKeyMinus(month, 1)),
  });
}

type Reads = {
  /** What is on screen, by day. */
  days: Summary;
  /** Everything, by day and unfiltered: what says since when there is data. */
  lived: Summary;
  bills: BillsView | null;
  /** «Restaurantes», when the screen is filtered by something with a name. */
  about?: string;
};

/** «¿Cómo voy en Restaurantes?» */
function ask(question: string, about: string | undefined): string {
  return `¿${question}${about ? ` en ${about}` : ""}?`;
}

/** The day picked, which takes the figure while the chart keeps the period. */
function dayTitle(day: string, about: string | undefined): string {
  return ask(`Cuánto gasté el ${formatIsoDayMonth(day)}`, about);
}

/** One stretch, day by day. */
export function runStanding(
  view: View,
  reads: Reads & { earlier: readonly Summary[] },
): RunStanding {
  const { range, month, running, windows, currency } = view;
  const days = daysOf(reads.days, currency);
  const everything = daysOf(reads.lived, currency);
  const inRange = within(days, range);
  const spent = sumOf(inRange.map((day) => day.outgoing)) ?? "0";
  const incoming = sumOf(inRange.map((day) => day.incoming)) ?? "0";

  /*
   * One month before is compared even when it began half way, as Resumen does,
   * and the card says since when there is data. An average of such months
   * would only be a lower number with no explanation, so those are left out.
   */
  const coverage = windows.map((window) => coverageOf(everything, window));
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
  const count = (to: number) =>
    isoDaysBetween(dayStringOf(range.from), dayStringOf(to - 1));
  const length = month ? daysInMonth(month) : count(range.to);

  const estimate =
    month && running ? estimateFor(view, month, everything, spent, reads.bills) : null;

  return {
    kind: "run",
    title: view.day
      ? dayTitle(view.day, reads.about)
      : ask(
          month
            ? running
              ? "Cómo voy"
              : `Cómo cerró ${monthName(month)}`
            : "Cuánto gasté",
          reads.about,
        ),
    dayAmount: amountOn(inRange, view.day),
    spent,
    fixed:
      reads.bills && !view.day
        ? fixedIn(reads.bills, range, scopeOf(view), spent)
        : null,
    incoming,
    previous,
    than: running && month ? `${reference} a esta altura` : reference,
    reference,
    compared,
    since:
      compared.length > 0 && coverage[compared[0] ?? 0] === "partial"
        ? (everything[0]?.day ?? null)
        : null,
    lines: linesOf({
      days,
      from: dayStringOf(range.from),
      lived: Math.min(length, count(until)),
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
      month && running && estimate === null && reads.bills !== null && isWhole(view)
        ? isWholeMonth(everything, monthKeyMinus(month, 1))
          ? "early"
          : "history"
        : null,
  };
}

/** Several months, one column each. */
export function monthsStanding(view: View, reads: Reads): MonthsStanding {
  const { range, currency } = view;
  const days = daysOf(reads.days, currency);
  const everything = daysOf(reads.lived, currency);
  const spentDays = within(days, range);
  const thisMonth = currentMonthKey();
  const months = monthsOf({
    range,
    spent: spentDays,
    lived: everything,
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
    title: view.day
      ? dayTitle(view.day, reads.about)
      : ask(
          amount === null ? "Cuánto gasté" : "Cuánto cuesta un mes normal",
          reads.about,
        ),
    dayAmount: amountOn(spentDays, view.day),
    spent: sumOf(spentDays.map((day) => day.outgoing)) ?? "0",
    fixed: reads.bills && !view.day ? sumOf(months.map((month) => month.fixed)) : null,
    incoming: sumOf(spentDays.map((day) => day.incoming)) ?? "0",
    months,
    normal: amount,
    over,
    running,
    estimate:
      running && fromStart && view.running
        ? estimateFor(view, thisMonth, everything, running.total, reads.bills)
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
    isWhole(view) &&
    allowance.currency === view.currency
    ? allowance
    : null;
}
