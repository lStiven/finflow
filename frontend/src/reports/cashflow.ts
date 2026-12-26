/**
 * «Entró y salió»: whether what came in was enough, month against month.
 *
 * Always whole months and always a few of them, whatever the period on
 * screen: one month alone does not say if running short is new.
 */

import type { Summary } from "@/api/queries";
import { monthKeyMinus, monthKeyOf, monthRange } from "@/lib/dates";
import { differenceOf, isZero } from "@/lib/money";
import { type Range, reportingNow } from "@/lib/periods";
import { monthKeys } from "@/reports/months";

const AT_LEAST = 6;
const AT_MOST = 12;

export type CashMonth = {
  key: string;
  incoming: string;
  outgoing: string;
  /** What was left; negative when more went out. */
  left: string;
};

/** The months drawn for a period: it ends where the period does. */
export function cashWindow(range: Range): Range {
  const last = monthKeyOf(range.to - 1);
  const asked = monthKeyOf(range.from);
  const usual = monthKeyMinus(last, AT_LEAST - 1);
  const oldest = monthKeyMinus(last, AT_MOST - 1);
  const wanted = asked < usual ? asked : usual;
  const first = wanted < oldest ? oldest : wanted;

  return {
    from: monthRange(first)?.from ?? range.from,
    to: Math.min(monthRange(last)?.to ?? range.to, reportingNow()),
  };
}

/**
 * One entry per month, oldest first, from the first one with any movement: a
 * month before Finflow is not a month of nothing, and one after it is.
 */
export function cashMonths(
  summary: Summary,
  { window, currency }: { window: Range; currency: string },
): CashMonth[] {
  const months = monthKeys(window).map((key) => {
    const totals = summary.groups
      .find((group) => group.key === key)
      ?.totals.find((entry) => entry.currency === currency);
    const incoming = totals?.incoming ?? "0";
    const outgoing = totals?.outgoing ?? "0";
    return { key, incoming, outgoing, left: differenceOf(incoming, outgoing) ?? "0" };
  });
  const first = months.findIndex(
    ({ incoming, outgoing }) => !isZero(incoming) || !isZero(outgoing),
  );
  return first < 0 ? [] : months.slice(first);
}
