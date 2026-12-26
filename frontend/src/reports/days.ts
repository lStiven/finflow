/**
 * The period, day by day: what the main chart draws and what it is held up
 * against.
 *
 * One read answers all of it. The API returns only the days that moved, so
 * these fill in the ones that did not, and every figure is still added through
 * integers: the last point of the line is the figure written above it.
 */

import type { Summary } from "@/api/queries";
import { averageOf, sumOf } from "@/lib/money";

export type Day = { day: string; outgoing: string; incoming: string };

/** A `group_by=day` summary in one currency, oldest first. */
export function daysOf(summary: Summary, currency: string): Day[] {
  return summary.groups
    .flatMap((group) => {
      const totals = group.totals.find((entry) => entry.currency === currency);
      return group.key && totals
        ? [{ day: group.key, outgoing: totals.outgoing, incoming: totals.incoming }]
        : [];
    })
    .sort((left, right) => left.day.localeCompare(right.day));
}

/** «2026-11» → 30. */
export function daysInMonth(month: string): number {
  const [year = 1970, index = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index, 0)).getUTCDate();
}

/** `count` calendar days from one, included. */
export function calendar(from: string, count: number): string[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  return Array.from({ length: Math.max(0, count) }, (_, index) =>
    new Date(start + index * 86_400_000).toISOString().slice(0, 10),
  );
}

/** How many days there are from one to another, both included. */
export function isoDaysBetween(from: string, to: string): number {
  const span = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.max(0, Math.round(span / 86_400_000) + 1);
}

/** What had gone out by the end of each day, for `count` days from `from`. */
export function runningTotal(
  days: readonly Day[],
  from: string,
  count: number,
): string[] {
  const spent = new Map(days.map((each) => [each.day, each.outgoing]));
  let total = "0";
  return calendar(from, count).map((day) => {
    total = sumOf([total, spent.get(day) ?? "0"]) ?? total;
    return total;
  });
}

/** Days into a month by which somebody already using this has moved money. */
const SETTLED_BY = 5;

/**
 * Whether a month was lived with Finflow from its start.
 *
 * Somebody who arrived on the 19th has eleven days of November, and calling
 * that a month would make December look like twice of it. Any movement up to
 * the 5th, in that month or before, says they were already here.
 */
export function isWholeMonth(days: readonly Day[], month: string): boolean {
  const first = days[0]?.day;
  return first !== undefined && first <= `${month}-0${SETTLED_BY}`;
}

/** Whether there is anything at all to compare with in a month. */
export function hasMonth(days: readonly Day[], month: string): boolean {
  const first = days[0]?.day;
  return first !== undefined && first.slice(0, 7) <= month;
}

export type Lines = {
  /** One per step of the axis. */
  days: string[];
  /** Up to today, or to the end of a period that is over. */
  current: string[];
  /** The whole earlier stretch, or null with nothing to compare. */
  before: string[] | null;
};

/**
 * The two lines of the chart, day against day.
 *
 * A shorter month holds its last figure: on the 31st, February had spent what
 * it spent by the 28th. `beforeNow` is the figure the sentence above the chart
 * compares with, and the last day lived shows that one: today it is what had
 * gone out by this same hour, and over a finished February it is all of
 * January and not its first 28 days.
 */
export function linesOf({
  days,
  from,
  lived,
  length,
  earlier,
  beforeNow,
}: {
  days: readonly Day[];
  from: string;
  /** Days of the period that have already come, today included. */
  lived: number;
  /** Days of the axis. */
  length: number;
  /** Where each earlier stretch starts and how many days it has. */
  earlier: readonly { from: string; length: number }[];
  beforeNow: string | null;
}): Lines {
  const runs = earlier.map((stretch) =>
    runningTotal(days, stretch.from, stretch.length),
  );
  const before =
    runs.length === 0
      ? null
      : Array.from({ length }, (_, index) =>
          index === lived - 1 && beforeNow !== null
            ? beforeNow
            : (averageOf(runs.map((run) => run[index] ?? run.at(-1) ?? "0")) ?? "0"),
        );

  return {
    days: calendar(from, length),
    current: runningTotal(days, from, Math.min(lived, length)),
    before,
  };
}
