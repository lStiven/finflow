/**
 * Several months at once: what one of them normally costs.
 *
 * A running total over half a year only ever goes up and answers nothing. The
 * question there is what a normal month is, so each month is one column, split
 * into its bills and the rest, and the average is of the months that are over
 * and were lived whole.
 */

import type { BillsView } from "@/api/queries";
import { monthKeyMinus, monthKeyOf, monthRange } from "@/lib/dates";
import { averageOf, differenceOf, sumOf } from "@/lib/money";
import type { Range } from "@/lib/periods";
import { type Day, hasMonth, isWholeMonth } from "@/reports/days";
import { type BillScope, fixedIn } from "@/reports/estimate";

export type Month = {
  key: string;
  total: string;
  /** In bills, by the day they were paid. */
  fixed: string;
  variable: string;
  /** Over, inside the period, and lived from its start: it can be averaged. */
  closed: boolean;
};

/** Every month of a window, oldest first. */
export function monthKeys({ from, to }: Range): string[] {
  const first = monthKeyOf(from);
  const keys = [monthKeyOf(to - 1)];
  while (keys[0] !== undefined && keys[0] > first) {
    keys.unshift(monthKeyMinus(keys[0], 1));
  }
  return keys;
}

export function monthsOf({
  range,
  spent,
  lived,
  bills,
  scope,
  thisMonth,
}: {
  range: Range;
  /** The spending on screen, by day. */
  spent: readonly Day[];
  /** Everything that moved, by day: what says since when there is data. */
  lived: readonly Day[];
  bills: BillsView | null;
  scope: BillScope;
  thisMonth: string;
}): Month[] {
  return monthKeys(range)
    .filter((key) => hasMonth(lived, key))
    .map((key) => {
      const whole = monthRange(key) ?? range;
      const window = {
        from: Math.max(whole.from, range.from),
        to: Math.min(whole.to, range.to),
      };
      const total =
        sumOf(
          spent.filter((day) => day.day.startsWith(key)).map((day) => day.outgoing),
        ) ?? "0";
      const fixed = bills ? fixedIn(bills, window, scope, total) : "0";

      return {
        key,
        total,
        fixed,
        variable: differenceOf(total, fixed) ?? total,
        closed:
          key < thisMonth &&
          window.from === whole.from &&
          window.to === whole.to &&
          isWholeMonth(lived, key),
      };
    });
}

/** What a month normally costs, and over which ones that is. */
export function normalMonth(months: readonly Month[]): {
  amount: string | null;
  over: Month[];
} {
  const over = months.filter((month) => month.closed);
  return { amount: averageOf(over.map((month) => month.total)), over };
}
