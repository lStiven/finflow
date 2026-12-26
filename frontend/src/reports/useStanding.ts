import { useQueries, useQuery } from "@tanstack/react-query";
import { allowanceQuery, type Summary } from "@/api/queries";
import { type Shown, useShown } from "@/lib/shown";
import { readsFor } from "@/reports/reads";
import type { View } from "@/reports/shape";
import {
  type MonthsStanding,
  monthsStanding,
  type RunStanding,
  runStanding,
  usableBills,
} from "@/reports/standing";

/** Something the card can do without, and whether it is still coming. */
export type Extra = { state: "ready" | "waiting" | "failed"; retry: () => void };

export type Standing = {
  /** What these figures are of, which may be the filter before the last one. */
  view: View;
  figures: RunStanding | MonthsStanding;
  earlier: readonly Summary[];
  bills: Extra;
  /** Anything at all in the months read, whatever is filtered. */
  lived: boolean;
};

const extraOf = (read: {
  data: unknown;
  isError: boolean;
  refetch: () => unknown;
}): Extra => ({
  state: read.data !== undefined ? "ready" : read.isError ? "failed" : "waiting",
  retry: () => void read.refetch(),
});

/**
 * The figures behind «¿Cómo voy?» and «Qué cambió».
 *
 * The bills are not waited for: they split the spending and give the estimate,
 * and how much was spent does not depend on them.
 */
export function useStanding(view: View, about: string | undefined): Shown<Standing> {
  const reads = readsFor(view);
  const days = useQuery(reads.days);
  const lived = useQuery(reads.lived);
  const bills = useQuery(reads.bills);
  const earlier = useQueries({ queries: reads.earlier });
  const before = earlier.flatMap((read) => (read.data ? [read.data] : []));

  let value: Standing | null = null;
  if (days.data && lived.data && before.length === earlier.length) {
    const from = {
      days: days.data,
      lived: lived.data,
      bills: usableBills(bills.data ?? null, view),
      about,
    };
    value = {
      view,
      figures:
        view.mode === "run"
          ? runStanding(view, { ...from, earlier: before })
          : monthsStanding(view, from),
      earlier: before,
      bills: extraOf(bills),
      lived: lived.data.groups.length > 0,
    };
  }

  return useShown(
    JSON.stringify([view, about]),
    value,
    [days, lived, ...earlier],
    [bills],
  );
}

/** What is left of the plan, which only this month has. */
export function useAllowance(view: View) {
  const read = useQuery({
    ...allowanceQuery,
    enabled: view.running && view.month !== null,
  });
  return { data: read.data ?? null, waiting: read.isLoading };
}
