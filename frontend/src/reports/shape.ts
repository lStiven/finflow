/**
 * Turning what the reports endpoints answer into what the charts draw.
 *
 * Kept out of the route for the usual reason this codebase keeps things out
 * of routes: it is the part with rules in it, and rules deserve tests. The
 * rules here are mostly about *nulls that do not mean the same thing* — the
 * API has three of them on this surface and confusing any two puts a wrong
 * word or a wrong colour on somebody's spending.
 */

import type {
  Currency,
  SpendingTotals,
  Summary,
  SummaryGroup,
  Trend,
  TrendBucket,
  TrendInterval,
} from "@/api/queries";
import type { ColumnBucket } from "@/components/charts/Columns";
import type { RankedRow } from "@/components/charts/RankedBars";
import {
  DISPLAY_TIMEZONE,
  dayStringOf,
  formatDate,
  formatMonthKey,
  fromLocalInput,
  monthRange,
} from "@/lib/dates";
import { compareAmounts, signOf, toChartValue } from "@/lib/money";
import type { Range } from "@/lib/periods";

const DAY = 86_400;

export type View = {
  range: Range;
  /** Still being lived: it ends now and not at its last day. */
  running: boolean;
  /**
   * `run` is one stretch followed day by day; `months` is several months, where
   * the question is what a normal one costs.
   */
  mode: "run" | "months";
  /** The one calendar month it is, when it is one. */
  month: string | null;
  /** The same days one period earlier. */
  previous: Range;
  /**
   * What every change is measured against: the previous period, or the three
   * before it, which are averaged. Never empty.
   */
  windows: Range[];
  currency: Currency;
  accountId?: string;
  /** What the whole screen is filtered by. */
  category?: string;
  merchantId?: string;
  /** One day of the period, for everything but the chart. */
  day?: string;
};

/** Everything counts: no filter beyond the period, the account and currency. */
export function isWhole(view: View): boolean {
  return (
    view.category === undefined &&
    view.merchantId === undefined &&
    view.day === undefined
  );
}

/** What the lists look at: the day picked, or the whole period. */
export function focusOf(view: View): Range {
  const from = view.day ? fromLocalInput(`${view.day}T00:00`) : null;
  return from === null ? view.range : { from, to: from + DAY };
}

/** The one currency's figures, or null when the period matched nothing. */
export function figures(
  totals: SpendingTotals[] | null | undefined,
  currency: string,
): SpendingTotals | null {
  return totals?.find((entry) => entry.currency === currency) ?? null;
}

/** The filters that reproduce what is on screen as a list of movements. */
export function drilldown(view: View, extra: Record<string, unknown> = {}) {
  const { from, to } = focusOf(view);
  return {
    from: dayStringOf(from),
    // The window's upper bound is exclusive and the list's is an inclusive
    // day, so the day named here is the one the last second falls in.
    to: dayStringOf(to - 1),
    account: view.accountId,
    category: view.category,
    merchant: view.merchantId,
    transfers: "exclude" as const,
    ...extra,
  };
}

/**
 * The filters that reproduce one column — one bucket of the run — as a list.
 *
 * Clamped to the window on screen: a month bucket can start before a custom
 * range does, and the column only counts the part inside it.
 */
export function bucketDrilldown(
  view: View,
  bucket: Pick<TrendBucket, "starts_at" | "ends_at">,
  extra: Record<string, unknown> = {},
) {
  const from = Math.max(bucket.starts_at, view.range.from);
  const to = Math.min(bucket.ends_at, view.range.to);

  return {
    ...drilldown(view, extra),
    from: dayStringOf(from),
    to: dayStringOf(to - 1),
  };
}

/** One month of the period as a list, never past the period's own ends. */
export function monthDrilldown(view: View, month: string) {
  const whole = monthRange(month);
  return bucketDrilldown(
    view,
    {
      starts_at: whole?.from ?? view.range.from,
      ends_at: whole?.to ?? view.range.to,
    },
    { direction: "outgoing" },
  );
}

/**
 * What to call one step of the axis.
 *
 * Read off the bucket's own `starts_at` rather than parsed out of its key: a
 * week's key is an ISO year and week, and `2026-W53` opens in December, so
 * turning the key back into a date is work the API already did correctly.
 */
export function describeBucket(
  bucket: TrendBucket,
  interval: TrendInterval,
): ColumnBucket {
  const at = new Date(bucket.starts_at * 1000);
  const zone = { timeZone: DISPLAY_TIMEZONE };

  if (interval === "month") {
    return {
      key: bucket.key,
      label: new Intl.DateTimeFormat("es-CO", { ...zone, month: "short" }).format(at),
      full: formatMonthKey(bucket.key),
      partial: bucket.partial,
    };
  }

  return {
    key: bucket.key,
    label: new Intl.DateTimeFormat("es-CO", {
      ...zone,
      day: "numeric",
      month: interval === "week" ? "short" : undefined,
    }).format(at),
    full:
      interval === "week"
        ? `Semana del ${formatDate(bucket.starts_at)}`
        : formatDate(bucket.starts_at),
    partial: bucket.partial,
  };
}

export function bucketsOf(trend: Trend, interval: TrendInterval): ColumnBucket[] {
  return trend.buckets.map((bucket) => describeBucket(bucket, interval));
}

export type RankedRowInput = {
  currency: string;
  tone: (key: string | null) => string;
  label: (group: SummaryGroup) => string;
  /** What tapping a row does, or undefined if nothing can show it. */
  onPick: (group: SummaryGroup) => (() => void) | undefined;
};

/**
 * A summary's buckets as ranked bars: all of them, largest first.
 *
 * A null key is spending the grouping could not place, which is a real row
 * with its own mark and nothing to filter by. A bucket that only took money
 * in is not spending and gets none.
 */
export function rankedRows(
  summary: Summary,
  { currency, tone, label, onPick }: RankedRowInput,
): RankedRow[] {
  const spent = summary.groups
    .map((group) => ({
      group,
      amount: figures(group.totals, currency)?.outgoing ?? "0",
    }))
    .filter(({ amount }) => signOf(amount) > 0)
    .sort((left, right) => compareAmounts(right.amount, left.amount));
  const peak = toChartValue(spent[0]?.amount ?? "0") || 1;

  return spent.map(({ group, amount }) => ({
    key: group.key ?? "__unplaced__",
    label: label(group),
    amount,
    fill: toChartValue(amount) / peak,
    tone: tone(group.key),
    onPick: onPick(group),
  }));
}
