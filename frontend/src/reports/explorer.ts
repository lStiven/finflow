/**
 * «En qué se fue», by day: every day of the period that has come, or the seven
 * of a week. Both are the same movements the chart above was drawn from, so
 * neither asks for anything and they cannot disagree with it.
 */

import { formatIsoDayMonth } from "@/lib/dates";
import { compareAmounts, sumOf } from "@/lib/money";
import type { Day } from "@/reports/days";
import { calendar } from "@/reports/days";

export type Column = {
  key: string;
  /** Under the column; empty where a label would not fit. */
  label: string;
  /** In words, for the reading and a screen reader. */
  full: string;
  amount: string;
};

/** A label every five days: thirty of them do not fit on a phone. */
const LABELLED = 5;

export function dayColumns(
  days: readonly Day[],
  from: string,
  count: number,
): Column[] {
  const spent = new Map(days.map((each) => [each.day, each.outgoing]));
  return calendar(from, count).map((day, index) => ({
    key: day,
    label: count <= 10 || index % LABELLED === 0 ? String(Number(day.slice(8))) : "",
    full: formatIsoDayMonth(day),
    amount: spent.get(day) ?? "0",
  }));
}

const WEEKDAYS = [
  ["Lun", "lunes"],
  ["Mar", "martes"],
  ["Mié", "miércoles"],
  ["Jue", "jueves"],
  ["Vie", "viernes"],
  ["Sáb", "sábados"],
  ["Dom", "domingos"],
] as const;

/**
 * Seven columns, always: a week missing its Sunday would read as a week of
 * six days, when the gap is the answer.
 */
export function weekdayColumns(days: readonly Day[]): Column[] {
  return WEEKDAYS.map(([label, full], index) => ({
    key: label,
    label,
    full: `Los ${full}`,
    amount:
      sumOf(
        days
          .filter(
            ({ day }) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7 === index,
          )
          .map((day) => day.outgoing),
      ) ?? "0",
  }));
}

/** The one read first: the day picked, or where the most went out. */
export function restingColumn(columns: readonly Column[], picked?: string): number {
  const at = columns.findIndex((column) => column.key === picked);
  if (at >= 0) return at;
  return columns.reduce(
    (best, column, index) =>
      compareAmounts(column.amount, columns[best]?.amount ?? "0") > 0 ? index : best,
    0,
  );
}
