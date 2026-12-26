/**
 * The reads behind Reportes, in one place, so the loader asks for exactly what
 * the screen subscribes to.
 *
 * Every one carries the same currency and account, which is what makes the
 * figures agree with each other. `transfers: "exclude"` is on all of them for
 * the same reason: money moved between the owner's own accounts is neither
 * spending nor income, and counting it would report a card payment as the
 * period's largest expense and again as income on the card.
 *
 * The earlier windows are read on their own instead of with the API's
 * `compare`, whose window is the days just before and not the same days: see
 * `sameDaysBefore`.
 */

import type { QueryClient } from "@tanstack/react-query";
import {
  allowanceQuery,
  billsBetweenQuery,
  categoriesQuery,
  summaryQuery,
} from "@/api/queries";
import { currentMonthKey, dayStringOf, monthKeyMinus, monthRange } from "@/lib/dates";
import type { Range } from "@/lib/periods";
import { cashWindow } from "@/reports/cashflow";
import { focusOf, type View } from "@/reports/shape";
import {
  type Comparison,
  closedComparison,
  monthsStanding,
  usableBills,
} from "@/reports/standing";

const MONTH = 31 * 86_400;
const NO_FILTER = { category: undefined, merchantId: undefined, day: undefined };

/** What every read of a view has in common. */
export function scopeFor(view: View, { from, to }: Range = view.range) {
  return {
    from,
    to,
    currency: view.currency,
    account_id: view.accountId,
    category: view.category,
    merchant_id: view.merchantId,
    transfers: "exclude" as const,
  };
}

export function spendingFor(view: View, range: Range = view.range) {
  return { ...scopeFor(view, range), direction: "outgoing" as const };
}

/**
 * From where the days are read: far enough back to draw every comparison on
 * offer, so changing it asks for nothing but its own total, and a month more
 * to know whether somebody was already here when the first of them began.
 */
function daysFrom(view: View): number {
  const back = view.month ? monthRange(monthKeyMinus(view.month, 4))?.from : undefined;
  return (
    back ?? Math.min(view.range.from, ...view.windows.map(({ from }) => from)) - MONTH
  );
}

/** «Qué cambió» of a category is its merchants; of everything, the categories. */
export function changedBy(view: View): "category" | "merchant" {
  return view.category === undefined ? "category" : "merchant";
}

export function readsFor(view: View) {
  const byDay = {
    from: view.mode === "months" ? view.range.from - MONTH : daysFrom(view),
    to: view.range.to,
  };
  // One day picked narrows the lists and leaves the chart whole.
  const spending = { ...spendingFor(view, focusOf(view)), order: "amount" as const };

  return {
    days: summaryQuery("day", scopeFor(view, byDay)),
    /** The same with no filter: since when there is data at all. */
    lived: summaryQuery(
      "day",
      scopeFor({ ...view, ...NO_FILTER, accountId: undefined }, byDay),
    ),
    categories: summaryQuery("category", spending),
    merchants: summaryQuery("merchant", spending),
    /** One per window it is compared with, in the same order. */
    earlier: view.windows.map((window) =>
      summaryQuery(changedBy(view), {
        ...spendingFor(view, window),
        order: "amount",
      }),
    ),
    bills: billsBetweenQuery(
      dayStringOf(view.range.from),
      dayStringOf(
        Math.max(view.range.to, monthRange(currentMonthKey())?.to ?? view.range.to) - 1,
      ),
    ),
  };
}

/** «Entró y salió»: whole months, both directions, whatever day is picked. */
export function cashRead(view: View) {
  return summaryQuery("month", scopeFor(view, cashWindow(view.range)));
}

/** The two groupings behind «Qué cambió» over several months. */
export function closedReads(view: View, comparison: Comparison) {
  return {
    now: summaryQuery(changedBy(view), {
      ...spendingFor(view, comparison.now),
      order: "amount",
    }),
    before: summaryQuery(changedBy(view), {
      ...spendingFor(view, comparison.before),
      order: "amount",
    }),
  };
}

/** The month that closed, by category, for its recap. */
export function recapRead(view: View, month: string) {
  return summaryQuery("category", {
    ...spendingFor(view, monthRange(month) ?? view.range),
    order: "amount",
  });
}

/**
 * Everything the screen draws, asked for ahead of it and together.
 *
 * Nobody waits for this: each block reads its own and shows it when it lands.
 * It is what lets a link start the reads while the finger is still on it.
 */
export async function loadReport(
  client: QueryClient,
  view: View,
  /** The month to recap over it, when there is one. */
  recap: string | null = null,
): Promise<void> {
  const reads = readsFor(view);
  const cached = { staleTime: "static" } as const;
  const bills = client.query({ ...reads.bills, ...cached }).catch(() => null);
  const days = client.query({ ...reads.days, ...cached });
  const lived = client.query({ ...reads.lived, ...cached });

  await Promise.all([
    days,
    bills,
    client.query({ ...reads.categories, ...cached }),
    lived,
    ...reads.earlier.map((read) => client.query({ ...read, ...cached })),
    client.query({ ...reads.merchants, ...cached }),
    client.query({ ...cashRead(view), ...cached }).catch(() => null),
    client.query(categoriesQuery),
    recap
      ? client.query({ ...recapRead(view, recap), ...cached }).catch(() => null)
      : null,
    view.running && view.month
      ? client.query({ ...allowanceQuery, ...cached }).catch(() => null)
      : null,
  ]);

  if (view.mode !== "months") return;
  // Which months closed is read off the days, so these two wait for them.
  const comparison = closedComparison(
    monthsStanding(view, {
      days: await days,
      lived: await lived,
      bills: usableBills(await bills, view),
    }).over,
  );
  if (comparison === null) return;
  const closed = closedReads(view, comparison);
  await Promise.all([
    client.query({ ...closed.now, ...cached }),
    client.query({ ...closed.before, ...cached }),
  ]);
}
