/**
 * «Qué cambió»: the few differences worth a sentence, biggest first.
 *
 * It reports and never explains. That there were three more purchases is in
 * the data; that somebody was careless, or that prices went up, is not, so
 * neither is ever said. And when nothing moved enough to matter, that is the
 * answer: five sentences about small change would hide the one month there is
 * something to read.
 */

import type { SummaryGroup } from "@/api/queries";
import {
  compareAmounts,
  differenceOf,
  dividedBy,
  shareOf,
  signOf,
  sumOf,
  toChartValue,
} from "@/lib/money";

const MOST = 5;
/** Under this a difference is not worth a sentence, whatever its share. */
const SMALL: Record<string, string> = { COP: "20000" };
const SMALL_ELSEWHERE = "5";
/** Nor under this many hundredths of what was being spent. */
const SMALL_SHARE = 2;

/**
 * The earlier stretch to show when something stopped: the one where it cost
 * the most. Against three months, last month may be one it was not in either.
 */
export function heaviestWindow(
  earlier: readonly (readonly SummaryGroup[])[],
  key: string | null,
  currency: string,
): number {
  const amounts = earlier.map((groups) => {
    const group = groups.find((each) => each.key === key);
    return group ? figuresOf(group, currency).amount : "0";
  });
  return amounts.reduce(
    (best, amount, index) =>
      compareAmounts(amount, amounts[best] ?? "0") > 0 ? index : best,
    0,
  );
}

export type Shift = {
  /** The bucket: a category or a merchant, null for spending with neither. */
  key: string | null;
  label: string;
  sign: 1 | -1;
  /** The difference, without its sign. */
  amount: string;
  current: string;
  previous: string;
  /** «por 3 compras más», already written. */
  reason: string;
};

function figuresOf(group: SummaryGroup, currency: string) {
  const totals = group.totals.find((entry) => entry.currency === currency);
  return { amount: totals?.outgoing ?? "0", count: totals?.movements ?? 0 };
}

/** What this spending is made of: one pays a bill and buys lunch. */
export const PAID: ReadonlySet<string | null> = new Set([
  null,
  "uncategorized",
  "utilities",
  "subscriptions",
  "fees",
  "education",
  "health",
  "other",
]);

export function nounFor(category: string | null): "pago" | "compra" {
  return PAID.has(category) ? "pago" : "compra";
}

export function whatChanged({
  current,
  earlier,
  stretches,
  currency,
  nounOf = nounFor,
}: {
  current: readonly SummaryGroup[];
  /** The groups of every earlier stretch, all together. */
  earlier: readonly SummaryGroup[];
  /** How many stretches those are: what they add up to is averaged over it. */
  stretches: number;
  currency: string;
  nounOf?: (key: string | null) => "pago" | "compra";
}): Shift[] {
  if (stretches < 1) return [];

  const now = tally(current, currency);
  const then = tally(earlier, currency);
  const total = sumOf([...then.values()].map((entry) => entry.amount)) ?? "0";
  const share = shareOf(total, SMALL_SHARE, 100 * stretches) ?? "0";
  const floor = SMALL[currency] ?? SMALL_ELSEWHERE;
  const threshold = compareAmounts(share, floor) > 0 ? share : floor;

  return [...new Set([...now.keys(), ...then.keys()])]
    .flatMap((key): Shift[] => {
      const is = now.get(key) ?? { label: "", amount: "0", count: 0 };
      const was = then.get(key) ?? { label: "", amount: "0", count: 0 };
      const previous = dividedBy(was.amount, stretches) ?? "0";
      const difference = differenceOf(is.amount, previous) ?? "0";
      const amount = difference.replace(/^-/, "");
      const sign = signOf(difference);
      if (sign === 0 || compareAmounts(amount, threshold) < 0) return [];

      return [
        {
          key,
          label: is.label || was.label,
          sign,
          amount,
          current: is.amount,
          previous,
          reason: reasonOf({
            now: is.count,
            before: Math.round(was.count / stretches),
            difference: toChartValue(amount),
            sign,
            previous: toChartValue(previous),
            noun: nounOf(key),
          }),
        },
      ];
    })
    .sort((left, right) => compareAmounts(right.amount, left.amount))
    .slice(0, MOST);
}

function tally(groups: readonly SummaryGroup[], currency: string) {
  const byKey = new Map<
    string | null,
    { label: string; amount: string; count: number }
  >();
  for (const group of groups) {
    const { amount, count } = figuresOf(group, currency);
    const held = byKey.get(group.key);
    byKey.set(group.key, {
      label: group.label,
      amount: held ? (sumOf([held.amount, amount]) ?? amount) : amount,
      count: count + (held?.count ?? 0),
    });
  }
  return byKey;
}

/**
 * The part of it the count can say.
 *
 * «Por 3 compras más» only when buying more often accounts for at least half
 * of the difference at the usual size. Otherwise both counts are given and the
 * reader sees for themselves that it was not how often.
 */
function reasonOf({
  now,
  before,
  difference,
  sign,
  previous,
  noun,
}: {
  now: number;
  before: number;
  difference: number;
  sign: 1 | -1;
  previous: number;
  noun: "pago" | "compra";
}): string {
  const counted = (count: number) => `${count} ${noun}${count === 1 ? "" : "s"}`;
  const one = noun === "compra" ? "una sola compra" : "un solo pago";

  if (now === 0) return "porque esta vez no hubo";

  const more = now - before;
  const explained =
    before > 0 && Math.sign(more) === sign
      ? (Math.abs(more) * previous) / before >= difference / 2
      : false;
  if (explained) return `por ${counted(Math.abs(more))} ${more > 0 ? "más" : "menos"}`;

  if (now === before) {
    return now === 1
      ? `en ${one}`
      : `en ${noun === "compra" ? "las mismas" : "los mismos"} ${counted(now)}`;
  }
  const said = now === 1 ? one : counted(now);
  return before === 0 ? `en ${said}` : `en ${said}, antes ${before}`;
}
