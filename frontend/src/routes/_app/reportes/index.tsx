/**
 * Reportes — what the money did over a window the reader chooses.
 *
 * The dashboard answers "how am I doing right now" and is fixed to this
 * month. This screen answers the questions that need a *period*, in the order
 * they come up: how it goes against the days before it, what changed, and
 * which few categories and merchants actually move the total.
 *
 * Two rules shape the whole thing. **One filter row scopes everything below
 * it**, so every figure on screen describes the same window and the numbers
 * always agree with each other. And **one currency drives the screen**,
 * because nothing in the backend converts between two — which is also what
 * makes ranking by amount answerable at all.
 *
 * The rules live in `@/reports`; this file is composition.
 */

import { useQuery, useSuspenseQueries, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { type ReactNode, useEffect } from "react";
import {
  accountsQuery,
  allowanceQuery,
  categoriesQuery,
  type SummaryGroup,
} from "@/api/queries";
import { useAuth } from "@/auth/AuthContext";
import { Columns } from "@/components/charts/Columns";
import { categoryTone, SPENDING_FILL } from "@/components/charts/palette";
import { RankedBars } from "@/components/charts/RankedBars";
import { PageHeader, type PageHelp } from "@/components/PageHeader";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/cn";
import { isZero } from "@/lib/money";
import { categoryLabels, labelFrom } from "@/merchants/categories";
import { useAskedSearch } from "@/navigation/useAskedSearch";
import { HowAmIDoing } from "@/reports/HowAmIDoing";
import { ReportFilters } from "@/reports/ReportFilters";
import { closedReads, loadReport, readsFor } from "@/reports/reads";
import {
  drilldown,
  rankedRows,
  type View,
  WEEKDAYS,
  weekdaySeries,
} from "@/reports/shape";
import {
  allowanceFor,
  type Comparison,
  closedComparison,
  monthsStanding,
  runStanding,
  usableBills,
} from "@/reports/standing";
import {
  categorySearch,
  hiddenKeys,
  lastView,
  parseSearch,
  type ReportSearch,
  rememberView,
  resolveView,
  viewToRestore,
  withChange,
} from "@/reports/view";
import { Movements, WhatChanged } from "@/reports/WhatChanged";

/** Six is where a ranked list stops being scannable; the rest becomes "Otros". */
const TOP_ROWS = 6;

/* ------------------------------------------------------------------ route */

export const Route = createFileRoute("/_app/reportes/")({
  validateSearch: parseSearch,
  // Before anything loads, so the wrong view is never drawn first, and in
  // place of the address, so «Atrás» does not land on a screen that leaves.
  beforeLoad: ({ context, search, cause }) => {
    const saved = viewToRestore({
      search,
      saved: context.session ? lastView(context.session.userId) : null,
      arriving: cause !== "stay",
    });
    if (saved) throw redirect({ to: "/reportes", search: saved, replace: true });
  },
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    /*
     * The accounts come first and alone because the currency is read off
     * them, and the currency is a parameter of every other call — a report
     * ranked by amount cannot be asked for without one. It is almost always a
     * cache hit: every other screen loads the same query.
     */
    const accounts = await context.queryClient.query({
      ...accountsQuery("all"),
      staleTime: "static",
    });
    await loadReport(context.queryClient, resolveView(deps, accounts));
  },
  component: ReportsScreen,
});

/** Every currency this person actually holds, in the order net worth reports. */
function heldCurrencies(accounts: { net_worth: { currency: string }[] }): string[] {
  return accounts.net_worth.map((entry) => entry.currency);
}

function ReportsScreen() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const { data: accounts } = useSuspenseQuery(accountsQuery("all"));
  const view = resolveView(search, accounts);
  const { session } = useAuth();
  const userId = session?.userId;
  useEffect(() => {
    if (userId) rememberView(userId, search);
  }, [userId, search]);
  /*
   * What was just chosen, while its figures load. The controls answer at once
   * and the figures already on screen stay, dimmed, until the new ones land.
   */
  const chosen = useAskedSearch(Route.to, search, parseSearch);
  const waiting = JSON.stringify(chosen) !== JSON.stringify(search);
  const change = (patch: Partial<ReportSearch>) =>
    navigate({ search: withChange(chosen, patch) });

  const reads = readsFor(view);
  const { data: days } = useSuspenseQuery(reads.days);
  const { data: byCategory } = useSuspenseQuery(reads.categories);
  const earlier = useSuspenseQueries({ queries: reads.earlier }).map(
    (read) => read.data,
  );
  const { data: byMerchant } = useSuspenseQuery(reads.merchants);
  const { data: byWeekday } = useSuspenseQuery(reads.weekday);
  const { data: largest } = useSuspenseQuery(reads.biggest);
  const { data: bills } = useQuery(reads.bills);
  const { data: allowance } = useQuery({
    ...allowanceQuery,
    enabled: view.running && view.month !== null,
  });
  /*
   * Every category on this screen arrives as a value and nothing else — a
   * summary bucket's label *is* its key — so one this person wrote would read
   * as `custom:mascotas` in a legend without their own name for it.
   */
  const { data: vocabulary } = useSuspenseQuery(categoriesQuery);
  const labels = categoryLabels(vocabulary.categories);

  const { currency } = view;
  const known = usableBills(bills ?? null, view);
  const standing =
    view.mode === "run"
      ? runStanding(view, { days, earlier, bills: known })
      : monthsStanding(view, { days, bills: known });
  const nameOf = (category: string | null) =>
    category === null ? "Sin comercio" : labelFrom(labels, category);
  const empty = isZero(standing.spent) && isZero(standing.incoming);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Reportes"
        lead="En qué se va tu plata, y cómo cambia."
        help={HELP}
      />

      <ReportFilters
        search={chosen}
        view={waiting ? resolveView(chosen, accounts) : view}
        accounts={accounts.accounts}
        currencies={heldCurrencies(accounts)}
        onChange={change}
        onReset={() => navigate({ search: {} })}
      />

      <div
        aria-busy={waiting}
        className={cn(
          "flex flex-col gap-4 transition-opacity duration-150",
          waiting && "opacity-60",
        )}
      >
        {empty ? (
          <NothingHere />
        ) : (
          <>
            <HowAmIDoing
              view={view}
              standing={standing}
              allowance={allowanceFor(allowance ?? null, view)}
              hidden={hiddenKeys(chosen.ocultas)}
              onHide={(keys) => change({ ocultas: keys.join(",") || undefined })}
            />

            {standing.kind === "run" ? (
              <WhatChanged
                title="Qué cambió"
                view={view}
                search={chosen}
                now={view.range}
                before={view.windows[standing.compared[0] ?? 0] ?? null}
                current={byCategory.groups}
                // Half a month behind would make every category look new.
                earlier={
                  standing.since
                    ? []
                    : standing.compared.flatMap((index) => earlier[index]?.groups ?? [])
                }
                stretches={standing.since ? 0 : standing.compared.length}
                reference={standing.reference}
                spent={standing.spent}
                nameOf={nameOf}
              />
            ) : (
              <ChangedOverMonths
                view={view}
                search={chosen}
                comparison={closedComparison(standing.over)}
                period={byCategory.groups}
                spent={standing.spent}
                nameOf={nameOf}
              />
            )}

            <Panel title="Gastos por categoría">
              <RankedBars
                rows={rankedRows(byCategory, {
                  view,
                  top: TOP_ROWS,
                  tone: categoryTone,
                  label: (group) => nameOf(group.key),
                  link: (group) =>
                    group.key === null
                      ? undefined
                      : {
                          to: "/reportes/categoria",
                          search: categorySearch(chosen, group.key),
                        },
                })}
                currency={currency}
                empty="No hay gastos registrados en este periodo."
              />
            </Panel>

            <div className="grid grid-cols-1 gap-4 [&>*]:min-w-0 lg:grid-cols-2">
              <Panel title="Dónde más gastas">
                <RankedBars
                  rows={rankedRows(byMerchant, {
                    view,
                    // Merchants appear nowhere else on the screen, so length
                    // carries the whole story and one hue is enough.
                    tone: () => SPENDING_FILL,
                    label: (group) =>
                      group.key === null ? "Sin comercio" : group.label,
                    link: (group) =>
                      group.key === null
                        ? undefined
                        : {
                            to: "/transacciones",
                            search: drilldown(view, { merchant: group.key }),
                          },
                  })}
                  currency={currency}
                  empty="Todavía no hay comercios reconocidos en este periodo."
                />
              </Panel>

              <Panel title="Por día de la semana">
                <Columns
                  mode="grouped"
                  buckets={WEEKDAYS.map((day) => ({
                    key: day.key,
                    label: day.short,
                    full: day.full,
                  }))}
                  series={weekdaySeries(byWeekday, currency)}
                  currency={currency}
                  caption="Gasto por día de la semana"
                />
              </Panel>
            </div>

            <Panel title="Tus mayores gastos">
              <Movements movements={largest.transactions} />
            </Panel>
          </>
        )}
      </div>
    </div>
  );
}

const HELP: PageHelp = {
  id: "reportes",
  points: [
    "Desliza el dedo por la gráfica para leer cada día, y toca una frase para ver sus movimientos.",
    "Reportes recuerda en este dispositivo cómo lo dejaste. «Volver a este mes» lo borra.",
    "Pasar plata entre tus cuentas no aparece como gasto.",
  ],
};

/* ------------------------------------------------------------------ parts */

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card lift={false} className="flex flex-col gap-4">
      <h2 className="font-medium text-base">{title}</h2>
      {children}
    </Card>
  );
}

/** The last month that closed, against the ones before it. */
function ChangedOverMonths({
  view,
  search,
  comparison,
  period,
  spent,
  nameOf,
}: {
  view: View;
  search: ReportSearch;
  comparison: Comparison | null;
  period: readonly SummaryGroup[];
  spent: string;
  nameOf: (category: string | null) => string;
}) {
  const reads = comparison && closedReads(view, comparison);
  const [now, before] = useSuspenseQueries({
    queries: reads ? Object.values(reads) : [],
  });
  const shared = { view, search, unplacedIn: period, spent, nameOf };

  if (!comparison || !now || !before) {
    return (
      <WhatChanged
        {...shared}
        title="Qué cambió"
        now={view.range}
        before={null}
        current={[]}
        earlier={[]}
        stretches={0}
        reference=""
      />
    );
  }
  return (
    <WhatChanged
      {...shared}
      title={comparison.title}
      now={comparison.now}
      before={comparison.before}
      current={now.data.groups}
      earlier={before.data.groups}
      stretches={comparison.stretches}
      reference={comparison.reference}
    />
  );
}

function NothingHere() {
  return (
    <Card lift={false} className="flex flex-col items-start gap-3">
      <div>
        <h2 className="font-medium">No hay nada que reportar en este periodo</h2>
        <p className="mt-1 text-muted text-sm">
          Cambia el periodo arriba, o conecta tu banco para que tus movimientos empiecen
          a llegar solos. También puedes registrar un gasto a mano.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link
          to="/conectar"
          className="rounded-lg border border-line px-3 py-1.5 text-muted text-xs transition-colors duration-150 hover:border-accent/40 hover:text-text"
        >
          Conectar mi banco
        </Link>
        <Link
          to="/transacciones/nueva"
          className="rounded-lg border border-line px-3 py-1.5 text-muted text-xs transition-colors duration-150 hover:border-accent/40 hover:text-text"
        >
          Registrar un gasto
        </Link>
      </div>
    </Card>
  );
}
