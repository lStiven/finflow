/**
 * How this month would close, and what a month is made of: the bills, which
 * come whatever one does, and everything else.
 *
 * **It is an estimate and says so.** What was already spent, plus the declared
 * bills still to come, plus the days left at the pace of the *variable*
 * spending. The bills already paid are left out of that pace: the rent of the
 * 1st, spread over the days lived, would be charged again a little every day.
 *
 * It never guesses in two places where a guess would pass for a fact. A bill
 * whose day went by without an answer may have been paid already, so it is
 * counted and shown apart, never added. And before the 7th, or without a whole
 * month behind, there is no estimate.
 */

import type { Bill, BillOccurrence, BillsView } from "@/api/queries";
import { chargedAmount } from "@/bills/schedule";
import { compareAmounts, differenceOf, roundedTo, shareOf, sumOf } from "@/lib/money";
import type { Range } from "@/lib/periods";

/** The bills a figure is about: one currency, and the filters of the screen. */
export type BillScope = {
  currency: string;
  accountId?: string;
  category?: string;
};

function inScope(
  occurrence: BillOccurrence,
  bills: ReadonlyMap<string, Bill>,
  scope: BillScope,
): boolean {
  if (occurrence.direction !== "outgoing") return false;
  if (occurrence.currency !== scope.currency) return false;
  const bill = bills.get(occurrence.bill_id);
  return (
    (scope.accountId === undefined || bill?.account_id === scope.accountId) &&
    (scope.category === undefined || bill?.category === scope.category)
  );
}

/**
 * What went out in bills inside a window.
 *
 * By the day the money moved and not the day it was due: November's rent paid
 * on the 2nd of December is in December's spending, so it is December's bill.
 * Without a movement nothing was added to the spending either. Never more than
 * what was spent, so what is left over is never negative.
 */
export function fixedIn(
  view: BillsView,
  window: Range,
  scope: BillScope,
  spent: string,
): string {
  const bills = new Map(view.bills.map((bill) => [bill.id, bill]));
  const paid = view.occurrences.filter(
    (occurrence) =>
      inScope(occurrence, bills, scope) &&
      occurrence.state === "paid" &&
      Boolean(occurrence.movement_id) &&
      typeof occurrence.settled_at === "number" &&
      occurrence.settled_at >= window.from &&
      occurrence.settled_at < window.to,
  );
  const fixed = sumOf(paid.map(chargedAmount)) ?? "0";
  return compareAmounts(fixed, spent) > 0 ? spent : fixed;
}

export type PendingBill = { key: string; name: string; dueOn: string; amount: string };

/** The bills of a month nobody has answered for: still to come, and gone by. */
export function openBills(
  view: BillsView,
  month: string,
  today: string,
  scope: BillScope,
): { pending: PendingBill[]; unanswered: number } {
  const bills = new Map(view.bills.map((bill) => [bill.id, bill]));
  const open = view.occurrences.filter(
    (occurrence) =>
      inScope(occurrence, bills, scope) &&
      occurrence.due_on.startsWith(month) &&
      (occurrence.state === "expected" || occurrence.state === "overdue"),
  );

  return {
    pending: open
      .filter((occurrence) => occurrence.due_on >= today)
      .map((occurrence) => ({
        key: `${occurrence.bill_id}:${occurrence.due_on}`,
        name: bills.get(occurrence.bill_id)?.name ?? "Factura",
        dueOn: occurrence.due_on,
        amount: occurrence.amount,
      }))
      .sort((left, right) => left.dueOn.localeCompare(right.dueOn)),
    unanswered: open.filter((occurrence) => occurrence.due_on < today).length,
  };
}

/** The first day an estimate is shown: under a week, one purchase is the pace. */
export const ESTIMATE_FROM_DAY = 7;

export type Estimate = {
  spent: string;
  pending: PendingBill[];
  unanswered: number;
  /** Variable spending per day lived. */
  pace: string;
  daysLeft: number;
  /** The pace over the days left. */
  rest: string;
  total: string;
  /** The total as it should be read: nobody knows an estimate to the peso. */
  rounded: string;
};

export function estimateClose({
  spent,
  fixed,
  pending,
  unanswered,
  day,
  monthDays,
  currency,
  wholeMonthBefore,
}: {
  spent: string;
  fixed: string;
  pending: PendingBill[];
  unanswered: number;
  /** The day of the month it is, which counts as lived. */
  day: number;
  monthDays: number;
  currency: string;
  wholeMonthBefore: boolean;
}): Estimate | null {
  if (day < ESTIMATE_FROM_DAY || !wholeMonthBefore) return null;

  const variable = differenceOf(spent, fixed);
  if (variable === null) return null;
  const daysLeft = Math.max(0, monthDays - day);
  const pace = shareOf(variable, 1, day);
  const rest = shareOf(variable, daysLeft, day);
  if (pace === null || rest === null) return null;

  const total = sumOf([spent, rest, ...pending.map((bill) => bill.amount)]);
  if (total === null) return null;

  return {
    spent,
    pending,
    unanswered,
    pace,
    daysLeft,
    rest,
    total,
    rounded: roundedTo(total, currency === "COP" ? 1000 : 1) ?? total,
  };
}
