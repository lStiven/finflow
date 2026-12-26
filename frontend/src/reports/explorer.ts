/**
 * «En qué se fue», by day: every day of the period that has come, or the seven
 * of a week. Both are the same movements the chart above was drawn from, so
 * neither asks for anything and they cannot disagree with it.
 *
 * And by category, as the slices of a ring.
 */

import { REMAINDER_FILL } from "@/components/charts/palette";
import { formatIsoDayMonth } from "@/lib/dates";
import { compareAmounts, signOf, sumOf } from "@/lib/money";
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
        days.filter(({ day }) => weekdayOf(day) === index).map((day) => day.outgoing),
      ) ?? "0",
  }));
}

/* --------------------------------------------------------------- calendar */

/** From «nothing» to «among the days that cost the most». */
export type Heat = 0 | 1 | 2 | 3 | 4;

export type Cell = Column & {
  /** «5», or «1 ene» where a month begins inside the period. */
  number: string;
  heat: Heat;
  /** Still to come. */
  ahead: boolean;
};

/**
 * The period as a calendar, Monday first.
 *
 * The heat is the quarter of the days with spending each one falls in. Held
 * against the dearest day instead, the day of the rent leaves all the others
 * the same pale colour.
 */
export function calendarCells(
  days: readonly Day[],
  { from, count, today }: { from: string; count: number; today: string },
): { lead: number; cells: Cell[] } {
  const columns = dayColumns(days, from, count);
  const ranked = columns
    .map((column) => column.amount)
    .filter((amount) => signOf(amount) > 0)
    .sort(compareAmounts);
  const heatOf = (amount: string): Heat => {
    if (signOf(amount) <= 0) return 0;
    const under = ranked.filter((each) => compareAmounts(each, amount) < 0).length;
    return Math.min(4, Math.floor((under / ranked.length) * 4) + 1) as Heat;
  };

  return {
    lead: weekdayOf(from),
    cells: columns.map((column, index) => ({
      ...column,
      number:
        index > 0 && column.key.endsWith("-01")
          ? formatIsoDayMonth(column.key).replace(" de ", " ")
          : String(Number(column.key.slice(8))),
      heat: heatOf(column.amount),
      ahead: column.key > today,
    })),
  };
}

/** Monday is 0. */
function weekdayOf(day: string): number {
  return (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/* ------------------------------------------------------------------- ring */

export type Slice = { key: string; label: string; amount: string; tone: string };

export const REST = "__rest__";

/**
 * The rows listed, each a slice, and the ones that are not as a last one, so
 * the ring is always the whole. One row alone is a circle that says nothing.
 */
export function ringSlices(rows: readonly Slice[], first: number): Slice[] {
  if (rows.length < 2) return [];
  const shown = rows.slice(0, first).map(({ key, label, amount, tone }) => ({
    key,
    label,
    amount,
    tone,
  }));
  const rest = rows.slice(first);
  if (rest.length === 0) return shown;
  return [
    ...shown,
    {
      key: REST,
      label: rest.length === 1 ? "La que falta" : `Las otras ${rest.length}`,
      amount: sumOf(rest.map((row) => row.amount)) ?? "0",
      tone: REMAINDER_FILL,
    },
  ];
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
