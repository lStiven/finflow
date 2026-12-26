import { useQueries, useQuery } from "@tanstack/react-query";
import { Block } from "@/components/ui/Block";
import { type Shown, useShown } from "@/lib/shown";
import { heaviestWindow } from "@/reports/changes";
import { closedReads, readsFor } from "@/reports/reads";
import { ChangesSkeleton } from "@/reports/Skeletons";
import type { View } from "@/reports/shape";
import { closedComparison } from "@/reports/standing";
import type { Standing } from "@/reports/useStanding";
import type { ReportSearch } from "@/reports/view";
import { WhatChanged } from "@/reports/WhatChanged";

/**
 * «Qué cambió», over the windows «¿Cómo voy?» is measured against; over
 * several months, the last one that closed against the ones before it.
 */
export function ChangedCard({
  view,
  search,
  standing,
  nameOf,
  onChange,
  className,
}: {
  view: View;
  search: ReportSearch;
  standing: Shown<Standing>;
  nameOf: (category: string | null) => string;
  onChange: (change: Partial<ReportSearch>) => void;
  className?: string;
}) {
  const reads = readsFor(view);
  const period = useQuery(view.category ? reads.merchants : reads.categories);
  const settled = standing.state === "ready" ? standing.value : null;
  const comparison =
    settled?.figures.kind === "months" ? closedComparison(settled.figures.over) : null;
  const closed = useQueries({
    queries: comparison ? Object.values(closedReads(view, comparison)) : [],
  });
  const [now, before] = closed.map((read) => read.data);

  const shown = useShown(
    JSON.stringify(view),
    settled && period.data && (comparison === null || (now && before))
      ? { ...settled, search, comparison, period: period.data.groups, now, before }
      : null,
    [period, ...closed],
  );
  // Without the figures it compares with there is nothing to wait for.
  const failed = standing.state === "failed";

  return (
    <Block
      shown={{
        ...shown,
        ...(failed ? { state: "failed" as const, value: null } : {}),
        retry: () => {
          standing.retry();
          shown.retry();
        },
      }}
      what="lo que cambió"
      skeleton={<ChangesSkeleton />}
      className={className}
    >
      {({ view, search, figures, earlier, comparison, period, now, before }) => {
        const shared = { view, search, spent: figures.spent, nameOf, onChange };
        if (figures.kind === "run") {
          const stretches = figures.compared.map(
            (index) => earlier[index]?.groups ?? [],
          );
          return (
            <WhatChanged
              {...shared}
              title="Qué cambió"
              now={view.range}
              beforeOf={(key) => {
                const at = heaviestWindow(stretches, key, view.currency);
                return view.windows[figures.compared[at] ?? 0] ?? null;
              }}
              current={period}
              // Half a month behind would make every category look new.
              earlier={figures.since ? [] : stretches.flat()}
              stretches={figures.since ? 0 : figures.compared.length}
              reference={figures.reference}
            />
          );
        }
        return (
          <WhatChanged
            {...shared}
            unplacedIn={period}
            title={comparison?.title ?? "Qué cambió"}
            now={comparison?.now ?? view.range}
            beforeOf={() => comparison?.before ?? null}
            current={now?.groups ?? []}
            earlier={before?.groups ?? []}
            stretches={comparison?.stretches ?? 0}
            reference={comparison?.reference ?? ""}
          />
        );
      }}
    </Block>
  );
}
