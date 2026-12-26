/**
 * «Así fue noviembre»: the month that closed, in two sentences, for whoever
 * opens Reportes in the first days of the next one.
 *
 * It is offered for a week and once: closed, or opened whole, it does not
 * come back. And it is only for a month lived from its start — half a month
 * is not how November was.
 */

import type { Summary } from "@/api/queries";
import { currentMonthKey, monthKeyMinus, monthRange, todayIso } from "@/lib/dates";
import { compareAmounts, signOf, sumOf } from "@/lib/money";
import type { Range } from "@/lib/periods";
import { daysOf, isWholeMonth } from "@/reports/days";
import { figures } from "@/reports/shape";
import { within } from "@/reports/standing";
import { isInitialView, type ReportSearch } from "@/reports/view";

const LAST_DAY = 7;
const HEAVIEST = 2;

/** The month to recap today, or null outside its week. */
export function recapMonth(today: string = todayIso()): string | null {
  return Number(today.slice(8)) <= LAST_DAY
    ? monthKeyMinus(today.slice(0, 7), 1)
    : null;
}

/** Over «este mes» as it opens and nothing else: who filtered came for that. */
export function wantsRecap(search: ReportSearch, seen: (month: string) => boolean) {
  const month = recapMonth();
  return month !== null && isInitialView(search) && !seen(month) ? month : null;
}

export type Recap = {
  month: string;
  spent: string;
  incoming: string;
  /** The categories that weighed the most, heaviest first. */
  heaviest: { key: string; amount: string }[];
  /** What the month before it had spent, when it was whole too. */
  previous: string | null;
};

export function recapOf({
  month,
  lived,
  categories,
  currency,
}: {
  month: string;
  /** Everything, by day. */
  lived: Summary;
  /** That month's spending, by category. */
  categories: Summary;
  currency: string;
}): Recap | null {
  const window = monthRange(month);
  const days = daysOf(lived, currency);
  if (!window || month >= currentMonthKey() || !isWholeMonth(days, month)) return null;

  const added = (range: Range, pick: "outgoing" | "incoming") =>
    sumOf(within(days, range).map((day) => day[pick])) ?? "0";
  const spent = added(window, "outgoing");
  if (signOf(spent) === 0) return null;

  const before = monthKeyMinus(month, 1);
  const beforeWindow = monthRange(before);
  return {
    month,
    spent,
    incoming: added(window, "incoming"),
    heaviest: categories.groups
      .flatMap(({ key, totals }) => {
        const amount = figures(totals, currency)?.outgoing ?? "0";
        return key !== null && signOf(amount) > 0 ? [{ key, amount }] : [];
      })
      .sort((left, right) => compareAmounts(right.amount, left.amount))
      .slice(0, HEAVIEST),
    previous:
      beforeWindow && isWholeMonth(days, before)
        ? added(beforeWindow, "outgoing")
        : null,
  };
}
