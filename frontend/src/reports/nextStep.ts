/**
 * The one thing worth offering beside a change, and the spending nobody has
 * placed. One step and not a menu: whoever opened a sentence asked why, and
 * three buttons under the answer is another question.
 */

import type {
  BudgetProgress,
  RecurringSeries,
  SummaryGroup,
  UncappedCategory,
} from "@/api/queries";
import { certaintyOf } from "@/bills/detected";
import { compareAmounts, isZero, shareOf, sumOf } from "@/lib/money";
import { UNCATEGORIZED } from "@/merchants/categories";
import { PAID, type Shift } from "@/reports/changes";

export type NextStep =
  | { kind: "classify" }
  | { kind: "declare"; name: string }
  | { kind: "capped"; name: string }
  | { kind: "cap"; preset: UncappedCategory }
  | { kind: "none" };

export function nextStep({
  shift,
  category = shift.key,
  series,
  budgets,
  currency,
}: {
  shift: Shift;
  /** The category the screen is filtered by: then the shift is a merchant. */
  category?: string | null;
  series: readonly RecurringSeries[];
  budgets: readonly BudgetProgress[];
  currency: string;
}): NextStep {
  if (category === null || category === UNCATEGORIZED) return { kind: "classify" };
  // A category with nothing in it this time needs neither a bill nor a cap.
  if (isZero(shift.current)) return { kind: "none" };

  // Clothes bought every month look like a series too, and are not a bill.
  const coming = series
    .filter(
      (found) =>
        PAID.has(category) &&
        found.bill_id === null &&
        found.direction === "outgoing" &&
        found.currency === currency &&
        found.category === category &&
        (category === shift.key || found.merchant_id === shift.key) &&
        certaintyOf(found) === "high",
    )
    .sort((left, right) => Number(right.confidence) - Number(left.confidence))[0];
  if (coming) return { kind: "declare", name: coming.name };

  const cap = budgets.find(
    (budget) =>
      !budget.retired &&
      budget.currency === currency &&
      budget.scope.categories.includes(category),
  );
  if (cap) return { kind: "capped", name: cap.name };

  return {
    kind: "cap",
    preset: {
      category,
      currency: currency as UncappedCategory["currency"],
      spent: shift.current,
    },
  };
}

/** From how many hundredths of the spending it is worth asking. */
const WORTH_ASKING = 5;

/** What has no merchant or no category, when it is enough to blur the rest. */
export function unplaced(
  groups: readonly SummaryGroup[],
  currency: string,
  spent: string,
): string | null {
  const amount = sumOf(
    groups
      .filter((group) => group.key === null || group.key === UNCATEGORIZED)
      .map(
        (group) =>
          group.totals.find((entry) => entry.currency === currency)?.outgoing ?? "0",
      ),
  );
  const floor = shareOf(spent, WORTH_ASKING, 100);
  if (amount === null || floor === null || isZero(amount)) return null;
  return compareAmounts(amount, floor) > 0 ? amount : null;
}
