/**
 * The window a report covers, and how finely to slice it.
 *
 * One decision drives the whole screen, so it lives in one place: the range
 * picks the interval the time charts step by, the previous window every delta
 * is measured against, and the days a drill-down link lands on.
 *
 * The subtle part is where a running period stops, and what it is measured
 * against. "Este mes" ends at *now*, and is compared with the **same days** of
 * the month before: the 1st to the 26th against the 1st to the 26th. The
 * API's own `compare` cannot say that — it takes the window of equal length
 * immediately before, which on the 26th of December is the 5th to the 30th of
 * November: a stretch without the 1st, so without the rent, and half of it
 * days that this month has not lived yet. So the screens read the previous
 * window themselves, and `sameDaysBefore` is the one place that names it.
 */

import type { TrendInterval } from "@/api/queries";
import {
  currentMonthKey,
  formatDayMonth,
  formatMonthKey,
  fromLocalInput,
  monthKeyMinus,
  monthKeyOf,
  monthRange,
  nowInSeconds,
  previousMonthKey,
} from "@/lib/dates";

export type PresetId = "mes" | "mes-pasado" | "3-meses" | "6-meses" | "ano" | "custom";

export type Range = { from: number; to: number };

export const PRESETS: { id: PresetId; label: string }[] = [
  { id: "mes", label: "Este mes" },
  { id: "mes-pasado", label: "Mes pasado" },
  { id: "3-meses", label: "3 meses" },
  { id: "6-meses", label: "6 meses" },
  { id: "ano", label: "Este año" },
  { id: "custom", label: "Personalizado" },
];

const HOUR = 3600;
const DAY = 86_400;

/**
 * The end of the hour that is running — the exclusive end of a running range.
 *
 * Rounded because, taken to the second, this lands in a react-query key, so
 * every render would be a different query: the loader's prefetch would never
 * be the component's cache hit, and the cache would grow an entry per second
 * the tab stayed open. The dashboard rounds for the same reason.
 *
 * Up, not down: the end is exclusive, and rounded down it hid everything
 * written in the hour so far — a purchase entered at 12:30 was missing from
 * «Este mes» until 13:00.
 */
export function reportingNow(): number {
  return (Math.floor(nowInSeconds() / HOUR) + 1) * HOUR;
}

/**
 * The half-open epoch range a preset covers.
 *
 * Null when a custom range is asked for without usable dates — the caller
 * falls back rather than charting an invented window.
 */
export function resolveRange(
  preset: PresetId,
  custom?: { from?: string; to?: string },
): Range | null {
  const now = reportingNow();
  const month = currentMonthKey();

  if (preset === "custom") {
    const from = custom?.from ? fromLocalInput(`${custom.from}T00:00`) : null;
    const until = custom?.to ? fromLocalInput(`${custom.to}T00:00`) : null;
    if (from === null || until === null) return null;
    // The chosen end day is included, so the exclusive bound is the midnight
    // after it — the same rule the movement list applies to its own inputs.
    const to = until + DAY;
    return to > from ? { from, to } : null;
  }

  if (preset === "mes-pasado") {
    // The one finished period on the list: both ends are real month bounds,
    // so its comparison is a whole month against a whole month.
    return monthRange(previousMonthKey(month));
  }

  if (preset === "ano") {
    const january = monthRange(`${month.slice(0, 4)}-01`);
    return january ? { from: january.from, to: now } : null;
  }

  const back = preset === "mes" ? 0 : preset === "3-meses" ? 2 : 5;
  const start = monthRange(monthKeyMinus(month, back));
  return start ? { from: start.from, to: now } : null;
}

/**
 * How wide one step of a time chart should be for a range this long.
 *
 * Daily columns over a year is 365 marks nobody can read, and monthly columns
 * over three weeks is one. The thresholds are where a chart stops being
 * legible rather than anything the data knows about.
 */
export function intervalFor({ from, to }: Range): TrendInterval {
  const days = (to - from) / DAY;
  if (days <= 32) return "day";
  if (days <= 130) return "week";
  return "month";
}

/** How many calendar months lie between two keys, `2026-11` to `2027-01` is 2. */
function monthsBetween(first: string, last: string): number {
  const [fromYear = 0, fromMonth = 0] = first.split("-").map(Number);
  const [toYear = 0, toMonth = 0] = last.split("-").map(Number);
  return (toYear - fromYear) * 12 + (toMonth - fromMonth);
}

/**
 * The window a period is compared with: the same days, one period earlier.
 *
 * From the first of a month, both ends move back by whole months, so the 1st
 * to the 26th meets the 1st to the 26th and a finished month meets a finished
 * one whatever their lengths. A day the earlier month does not have is not
 * borrowed from the next: on the 31st of March the comparison is all of
 * February.
 *
 * A custom range that opens mid-month has no «same days» to speak of, so it
 * takes the same number of days immediately before.
 *
 * `yearly` compares with last year's months instead of the ones just before,
 * which is what «Este año» means. A range that reaches past now is measured
 * only as far as now: the days still to come have spent nothing.
 *
 * `times` goes further back, always from the range itself: three months ago is
 * its own days, not the days of a February that had already cut them short.
 */
export function sameDaysBefore(
  range: Range,
  {
    yearly = false,
    times = 1,
    now = reportingNow(),
  }: { yearly?: boolean; times?: number; now?: number } = {},
): Range {
  const { from } = range;
  const to = from < now ? Math.min(range.to, now) : range.to;
  const firstKey = monthKeyOf(from);
  const lastKey = monthKeyOf(to - 1);
  const opening = monthRange(firstKey);
  const closing = monthRange(lastKey);

  if (opening?.from !== from || !closing) {
    const start = from - Math.ceil((to - from) / DAY) * DAY * times;
    return { from: start, to: start + (to - from) };
  }

  const back = (yearly ? 12 : monthsBetween(firstKey, lastKey) + 1) * times;
  const start = monthRange(monthKeyMinus(firstKey, back));
  const end = monthRange(monthKeyMinus(lastKey, back));
  if (!start || !end) return { from: from - (to - from), to: from };

  return {
    from: start.from,
    to: to === closing.to ? end.to : Math.min(end.from + (to - closing.from), end.to),
  };
}

/**
 * The month being lived and the days it is compared with.
 *
 * Resumen and Reportes both read this, which is what makes «Este mes» one
 * figure and one change on both. Asked per render rather than kept: a tab left
 * open past the 31st would go on naming the old month.
 */
export function runningMonth(): {
  month: string;
  previousMonth: string;
  range: Range;
  previous: Range;
} {
  const month = currentMonthKey();
  const range = resolveRange("mes") ?? { from: 0, to: DAY };
  return {
    month,
    previousMonth: previousMonthKey(month),
    range,
    previous: sameDaysBefore(range),
  };
}

/**
 * A window in words: «noviembre» for a whole month, «1 al 26 de nov» for part
 * of one, both dates when it crosses months.
 */
export function describeRange({ from, to }: Range): string {
  const firstKey = monthKeyOf(from);
  const lastKey = monthKeyOf(to - 1);
  const whole = monthRange(firstKey);
  const thisYear = currentMonthKey().slice(0, 4);
  const yearOf = (key: string) =>
    key.slice(0, 4) === thisYear ? "" : ` de ${key.slice(0, 4)}`;

  if (whole && whole.from === from && whole.to === to) {
    return `${formatMonthKey(firstKey).split(" ")[0]}${yearOf(firstKey)}`;
  }

  const first = formatDayMonth(from);
  const last = formatDayMonth(to - 1);
  if (first === last && firstKey === lastKey) return `${first}${yearOf(firstKey)}`;
  if (firstKey === lastKey) {
    return `${first.split(" ")[0]} al ${last}${yearOf(firstKey)}`;
  }
  return `${first}${firstKey.slice(0, 4) === lastKey.slice(0, 4) ? "" : yearOf(firstKey)} al ${last}${yearOf(lastKey)}`;
}

/** The same window after a verb or a «más que»: «en noviembre», «del 1 al 26 de nov». */
export function describeWhen(range: Range): string {
  const text = describeRange(range);
  if (!/^\d/.test(text)) return `en ${text}`;
  return text.includes(" al ") ? `del ${text}` : `el ${text}`;
}
