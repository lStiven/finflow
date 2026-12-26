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
import type { ColumnBucket, ColumnSeries } from "@/components/charts/Columns";
import { categoryTone, REMAINDER_FILL } from "@/components/charts/palette";
import {
  currentMonthKey,
  DISPLAY_TIMEZONE,
  dayStringOf,
  formatDate,
  formatMonthKey,
  monthKeyOf,
} from "@/lib/dates";
import { dividedBy, sumOf, toChartValue } from "@/lib/money";
import type { Range } from "@/lib/periods";

const DAY = 86_400;

export type View = {
  range: Range;
  /** The same days one period earlier, which every change is measured against. */
  previous: Range;
  currency: Currency;
  accountId?: string;
  interval: TrendInterval;
};

export const WEEKDAYS = [
  { key: "1", short: "Lun", full: "Lunes" },
  { key: "2", short: "Mar", full: "Martes" },
  { key: "3", short: "Mié", full: "Miércoles" },
  { key: "4", short: "Jue", full: "Jueves" },
  { key: "5", short: "Vie", full: "Viernes" },
  { key: "6", short: "Sáb", full: "Sábado" },
  { key: "7", short: "Dom", full: "Domingo" },
] as const;

/** The one currency's figures, or null when the period matched nothing. */
export function figures(
  totals: SpendingTotals[] | null | undefined,
  currency: string,
): SpendingTotals | null {
  return totals?.find((entry) => entry.currency === currency) ?? null;
}

export function netOf(totals: SpendingTotals): number {
  return Number(totals.net) || 0;
}

export function elapsedDays({ from, to }: Range): number {
  return Math.max(1, Math.round((to - from) / DAY));
}

/**
 * The month «Por categoría» opens on, for the range this screen is showing:
 * the one its last instant falls in. Undefined for the running month, which
 * is that screen's own default — so its address stays the plain one.
 *
 * Without it the link always opened the running month, and so did that
 * screen's own link to Transacciones: somebody reading September landed on a
 * list of November.
 */
export function categoryMonthOf(
  range: Range,
  thisMonth: string = currentMonthKey(),
): string | undefined {
  const month = monthKeyOf(range.to - 1);
  return month === thisMonth ? undefined : month;
}

/** Spending per day of the window. */
export function perDay(outgoing: string, range: Range): string {
  return dividedBy(outgoing, elapsedDays(range)) ?? "0";
}

/** The filters that reproduce this window as a list of movements. */
export function drilldown(view: View, extra: Record<string, unknown> = {}) {
  return {
    from: dayStringOf(view.range.from),
    // The window's upper bound is exclusive and the list's is an inclusive
    // day, so the day named here is the one the last second falls in.
    to: dayStringOf(view.range.to - 1),
    account: view.accountId,
    transfers: "exclude",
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

function pointsOf(
  points: Trend["series"][number]["points"],
  pick: (totals: SpendingTotals) => string,
) {
  return points.map((point) => {
    const amount = point.totals[0] ? pick(point.totals[0]) : "0";
    return { value: toChartValue(amount), amount };
  });
}

/**
 * The cashflow chart: one undivided band read as two.
 *
 * `dimension=none` is asked for rather than a split, because every point
 * already carries what came in and what went out — the two series here are
 * the two halves of one band, not two queries.
 */
export function cashflowSeries(trend: Trend): ColumnSeries[] {
  const band = trend.series[0];
  const empty = trend.buckets.map(() => ({ value: 0, amount: "0" }));

  return [
    {
      key: "incoming",
      label: "Ingresos",
      tone: "bg-incoming",
      points: band ? pointsOf(band.points, (t) => t.incoming) : empty,
    },
    {
      key: "outgoing",
      label: "Gastos",
      tone: "bg-accent",
      points: band ? pointsOf(band.points, (t) => t.outgoing) : empty,
    },
  ];
}

/**
 * The stacked run's bands, each in its category's own colour.
 *
 * Two different things arrive with a null key and they must not be conflated:
 * a band inside `series` is spending the dimension **could not place** — a
 * counterparty no merchant owns yet — which is a real bucket with its own mark,
 * while `others` is the tail that `series` **folded** and is not an identity
 * at all. Calling the first one "Otros" would quietly rename somebody's
 * unattributed spending into a remainder that is already on the chart.
 */
export function bandsOf(
  trend: Trend,
  /*
   * The chart is stacked by category, and a category band's label arrives as
   * its own value — `groceries`, or `custom:mascotas` for one this person
   * wrote. Neither is a word anybody reads, so the legend is built from the
   * same copy every other category on the screen uses.
   */
  label: (value: string) => string = (value) => value,
): ColumnSeries[] {
  const bands: ColumnSeries[] = trend.series.map((band, index) => ({
    key: band.key ?? `__unplaced-${index}`,
    label: band.key === null ? "Sin comercio" : label(band.key),
    tone: categoryTone(band.key),
    points: pointsOf(band.points, (t) => t.outgoing),
  }));

  if (trend.others) {
    bands.push({
      key: "__otros__",
      label: `Otras (${trend.folded})`,
      tone: REMAINDER_FILL,
      points: pointsOf(trend.others.points, (t) => t.outgoing),
    });
  }

  return bands;
}

/**
 * Seven columns, always.
 *
 * The API only returns the weekdays that saw movement, and a week missing its
 * Sunday would read as a six-day week. Here the gap *is* the answer — "you
 * never spend on Sundays" — so the zeros are filled in rather than left out.
 */
export function weekdaySeries(summary: Summary, currency: string): ColumnSeries[] {
  const byKey = new Map(summary.groups.map((group) => [group.key, group]));

  return [
    {
      key: "outgoing",
      label: "Gastos",
      tone: "bg-accent",
      points: WEEKDAYS.map((day) => {
        const amount =
          byKey.get(day.key)?.totals.find((t) => t.currency === currency)?.outgoing ??
          "0";
        return { value: toChartValue(amount), amount };
      }),
    },
  ];
}

export type RankedRowInput = {
  view: View;
  /**
   * The same grouping over the days it is compared with. Undefined when
   * nothing was compared, which is not the same as having spent nothing.
   */
  before?: Summary;
  /** Show this many and fold the rest into one last row. */
  top?: number;
  tone: (key: string | null) => string;
  label: (group: SummaryGroup) => string;
  /** The filters that open this row as a list, or undefined if it cannot be. */
  link: (group: SummaryGroup) => Record<string, unknown> | undefined;
};

export type ShapedRow = {
  key: string;
  label: string;
  amount: string;
  fill: number;
  tone: string;
  previous?: string;
  to?: { to: "/transacciones"; search: Record<string, unknown> };
};

/**
 * A summary's buckets as ranked bars, with the folded remainder on the end.
 *
 * The remainder keeps no key: unlike a real bucket it cannot be reopened as
 * the list behind it, so it gets no link.
 */
export function rankedRows(summary: Summary, options: RankedRowInput): ShapedRow[] {
  const { view, before, top = Number.POSITIVE_INFINITY, tone, label, link } = options;

  const amountOf = (group: SummaryGroup) =>
    figures(group.totals, view.currency)?.outgoing ?? "0";
  const was = (key: string | null) => {
    if (before === undefined) return undefined;
    const group = before.groups.find((candidate) => candidate.key === key);
    return group ? amountOf(group) : "0";
  };

  const spent = summary.groups.filter((group) => toChartValue(amountOf(group)) > 0);
  const shown = spent.slice(0, top);
  const tail = spent.slice(top);
  const folded =
    tail.length > 0
      ? { count: tail.length, amount: sumOf(tail.map(amountOf)) ?? "0" }
      : summary.others && toChartValue(amountOf(summary.others)) > 0
        ? { count: summary.folded, amount: amountOf(summary.others) }
        : null;

  const peak =
    Math.max(
      ...shown.map((group) => toChartValue(amountOf(group))),
      toChartValue(folded?.amount ?? "0"),
    ) || 1;

  const rows: ShapedRow[] = shown.map((group, index) => {
    const target = link(group);
    return {
      key: group.key ?? `__row-${index}`,
      label: label(group),
      amount: amountOf(group),
      fill: toChartValue(amountOf(group)) / peak,
      tone: tone(group.key),
      previous: was(group.key),
      to: target
        ? { to: "/transacciones" as const, search: drilldown(view, target) }
        : undefined,
    };
  });

  if (folded) {
    rows.push({
      key: "__rest__",
      label: `Los demás (${folded.count})`,
      amount: folded.amount,
      fill: toChartValue(folded.amount) / peak,
      tone: REMAINDER_FILL,
      previous:
        before && tail.length > 0
          ? (sumOf(tail.map((group) => was(group.key) ?? "0")) ?? undefined)
          : undefined,
    });
  }

  return rows;
}
