/**
 * One category, month by month: the figures the category screen is built on.
 *
 * Pure, and kept apart from the screen for the one decision worth testing —
 * what "on average" means. A plain mean of the last six months is wrong for
 * anybody who started using Finflow three months ago: the three months before
 * that read as zero, and the average comes out half of what they spend. So
 * the average starts at the first month this category had any spending, and
 * says how many months it is made of. The month being looked at is not in it:
 * it is what the average is held up against. The chart draws this same figure
 * instead of taking its own, so the screen has one average and not two.
 */

import type { Summary, Trend } from "@/api/queries";
import { monthRange } from "@/lib/dates";
import { averageOf, toChartValue } from "@/lib/money";
import type { Range } from "@/lib/periods";

export type MonthFigure = {
  /** The bucket's key, `2026-10`. */
  key: string;
  /** What this category spent that month, in the screen's currency. */
  outgoing: string;
  /** The month is not over yet. */
  partial: boolean;
};

/** A month-interval, no-dimension trend read as one figure per month. */
export function monthlyOutgoing(trend: Trend, currency: string): MonthFigure[] {
  const points = trend.series[0]?.points ?? [];

  return trend.buckets.map((bucket, index) => {
    const totals = points[index]?.totals ?? [];
    const figure = totals.find((entry) => entry.currency === currency);

    return {
      key: bucket.key,
      outgoing: figure?.outgoing ?? "0",
      partial: bucket.partial ?? false,
    };
  });
}

export type CategoryStats = {
  /** The chosen month — the last one in the run. */
  total: string;
  /** The month before it, or null when the run has only one. */
  previous: string | null;
  /** Mean of the months before the chosen one, from the first that spent. */
  average: string | null;
  /** How many months that average is made of. */
  averagedOver: number;
};

/**
 * What a month of this category normally costs, over the months given.
 *
 * From the first one that spent anything, and saying over how many: see the
 * top of this file.
 */
export function averageMonth(months: readonly MonthFigure[]): {
  average: string | null;
  averagedOver: number;
} {
  const first = months.findIndex((month) => toChartValue(month.outgoing) > 0);
  const counted = first === -1 ? [] : months.slice(first);

  return {
    average: averageOf(counted.map((month) => month.outgoing)),
    averagedOver: counted.length,
  };
}

/**
 * The months that are whole inside a period, which are the ones an average can
 * take: half of October is not what an October costs.
 */
export function wholeMonthsIn(
  months: readonly MonthFigure[],
  range: Range,
  thisMonth: string,
): MonthFigure[] {
  return months.filter(({ key }) => {
    const whole = monthRange(key);
    return (
      key !== thisMonth &&
      whole !== null &&
      whole.from >= range.from &&
      whole.to <= range.to
    );
  });
}

/** Each month of a period, counting only the days inside it. */
export function monthsInside(summary: Summary, currency: string): MonthFigure[] {
  return summary.groups.flatMap((group) => {
    const figure = group.totals.find((entry) => entry.currency === currency);
    return group.key && figure
      ? [{ key: group.key, outgoing: figure.outgoing, partial: false }]
      : [];
  });
}

/** The month that cost the most, or null when none cost anything. */
export function dearestMonth(months: readonly MonthFigure[]): MonthFigure | null {
  const dearest = months.reduce<MonthFigure | null>(
    (best, month) =>
      best === null || toChartValue(month.outgoing) > toChartValue(best.outgoing)
        ? month
        : best,
    null,
  );
  return dearest && toChartValue(dearest.outgoing) > 0 ? dearest : null;
}

export function categoryStats(months: readonly MonthFigure[]): CategoryStats {
  const chosen = months.at(-1);
  const before = months.slice(0, -1);
  const total = chosen?.outgoing ?? "0";
  const previous = before.at(-1)?.outgoing ?? null;

  return {
    total,
    previous,
    ...averageMonth(before),
  };
}
