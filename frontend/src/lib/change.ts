/**
 * What changed between two amounts, and whether a percentage may say it.
 *
 * The amount always leads. A percentage describes a change only when the
 * figure it starts from means something: against $ 3.000 any ordinary month is
 * «3278% más», which is correct and tells nobody anything. So it is left out
 * when the base is small or the result is past `MAX_PERCENT`, and the
 * difference in money stands alone.
 */

import { differenceOf, percentChange, signOf } from "@/lib/money";

/** Under this a base is small change, and a percentage of it is noise. */
const SMALL_BASE: Record<string, string> = { COP: "50000" };
const SMALL_BASE_ELSEWHERE = "20";

const MAX_PERCENT = 200;

export type Change = {
  /** `current - previous`: 1 is more, -1 less, 0 the same. */
  sign: -1 | 0 | 1;
  /** How much, without its sign. */
  amount: string;
  /** «26%», «8,4%» — or null when it would mislead. */
  percent: string | null;
};

/** `amount` without its sign: the word or the arrow beside it says which way. */
export function magnitude(amount: string): string {
  return amount.replace(/^[+-]/, "");
}

/** The change from one amount to another, or null when either is not one. */
export function changeBetween(
  previous: string,
  current: string,
  currency: string,
): Change | null {
  const difference = differenceOf(current, previous);
  if (difference === null) return null;

  return {
    sign: signOf(difference),
    amount: magnitude(difference),
    percent: percentText(previous, current, currency),
  };
}

function percentText(
  previous: string,
  current: string,
  currency: string,
): string | null {
  const floor = SMALL_BASE[currency.toUpperCase()] ?? SMALL_BASE_ELSEWHERE;
  const spare = differenceOf(magnitude(previous), floor);
  if (spare === null || signOf(spare) < 0) return null;

  const change = percentChange(previous, current);
  if (change === null || Math.abs(change) > MAX_PERCENT) return null;

  const size = Math.abs(change);
  const digits = size < 10 ? 1 : 0;
  if (Number(size.toFixed(digits)) === 0) return null;

  return new Intl.NumberFormat("es-CO", {
    style: "percent",
    maximumFractionDigits: digits,
  }).format(size / 100);
}
