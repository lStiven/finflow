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
import {
  type Account,
  accountsQuery,
  allowanceQuery,
  categoriesQuery,
  type SummaryGroup,
} from "@/api/queries";
import { PageHeader, type PageHelp } from "@/components/PageHeader";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/cn";
import { isZero } from "@/lib/money";
import { categoryLabels, labelFrom } from "@/merchants/categories";
import { useAskedSearch } from "@/navigation/useAskedSearch";
import { ActiveFilters } from "@/reports/ActiveFilters";
import { daysOf } from "@/reports/days";
import { Explorer } from "@/reports/Explorer";
import { HowAmIDoing } from "@/reports/HowAmIDoing";
import { ReportFilters } from "@/reports/ReportFilters";
import { closedReads, loadReport, readsFor } from "@/reports/reads";
import { isWhole, type View } from "@/reports/shape";
import {
  allowanceFor,
  type Comparison,
  closedComparison,
  monthsStanding,
  runStanding,
  usableBills,
  within,
} from "@/reports/standing";
import {
  hiddenKeys,
  lastView,
  parseSearch,
  type ReportSearch,
  rememberView,
  resolveView,
  sameView,
  viewToRestore,
  withChange,
} from "@/reports/view";
import { WhatChanged } from "@/reports/WhatChanged";

/* ------------------------------------------------------------------ route */

export const Route = createFileRoute("/_app/reportes/")({
  validateSearch: parseSearch,
  // Before anything loads, so the wrong view is never drawn first, and in
  // place of the address, so «Atrás» does not land on a screen that leaves.
  beforeLoad: ({ context, search, cause, preload }) => {
    const saved = viewToRestore({
      search,
      saved: context.session ? lastView(context.session.userId) : null,
      arriving: cause !== "stay",
    });
    if (saved) throw redirect({ to: "/reportes", search: saved, replace: true });
    // Kept as it is asked for: whoever filters and leaves at once finds it so.
    if (context.session && !preload) rememberView(context.session.userId, search);
  },
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    /*
     * These two come first because the rest is asked for with what they say:
     * the currency is read off the accounts, and a report ranked by amount
     * cannot be asked for without one; and a category that does not exist is
     * refused by the API. Almost always a cache hit: every screen loads them.
     */
    const [accounts, vocabulary] = await Promise.all([
      context.queryClient.query({ ...accountsQuery("all"), staleTime: "static" }),
      context.queryClient.query({ ...categoriesQuery, staleTime: "static" }),
    ]);
    await loadReport(
      context.queryClient,
      resolveView(deps, holdingsOf(accounts, vocabulary)),
    );
  },
  component: ReportsScreen,
});

/** What an address is checked against: what this person really has. */
function holdingsOf(
  accounts: { accounts: Account[]; net_worth: { currency: string }[] },
  vocabulary: { categories: { value: string }[] },
) {
  return { ...accounts, categories: vocabulary.categories.map(({ value }) => value) };
}

/** Every currency this person actually holds, in the order net worth reports. */
function heldCurrencies(accounts: { net_worth: { currency: string }[] }): string[] {
  return accounts.net_worth.map((entry) => entry.currency);
}

function ReportsScreen() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const { data: accounts } = useSuspenseQuery(accountsQuery("all"));
  const { data: vocabulary } = useSuspenseQuery(categoriesQuery);
  const holdings = holdingsOf(accounts, vocabulary);
  const view = resolveView(search, holdings);
  /*
   * What was just chosen, while its figures load. The controls answer at once
   * and the figures already on screen stay, dimmed, until the new ones land.
   */
  const chosen = useAskedSearch(Route.to, search, parseSearch);
  const waiting = !sameView(chosen, search);
  const change = (patch: Partial<ReportSearch>) =>
    navigate({ search: withChange(chosen, patch) });

  const reads = readsFor(view);
  const { data: days } = useSuspenseQuery(reads.days);
  const { data: lived } = useSuspenseQuery(reads.lived);
  const { data: byCategory } = useSuspenseQuery(reads.categories);
  const earlier = useSuspenseQueries({ queries: reads.earlier }).map(
    (read) => read.data,
  );
  const { data: byMerchant } = useSuspenseQuery(reads.merchants);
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
  const labels = categoryLabels(vocabulary.categories);

  const nameOf = (category: string | null) =>
    category === null ? "Sin comercio" : labelFrom(labels, category);
  const merchant = byMerchant.groups.find(({ key }) => key === view.merchantId)?.label;
  const known = usableBills(bills ?? null, view);
  const about = merchant ?? (view.category ? nameOf(view.category) : undefined);
  const standing =
    view.mode === "run"
      ? runStanding(view, { days, lived, earlier, bills: known, about })
      : monthsStanding(view, { days, lived, bills: known, about });
  const empty = isZero(standing.spent) && isZero(standing.incoming);
  // Every merchant is one row and every day has nothing before it.
  const comparable = !view.merchantId && !view.day;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Reportes"
        lead="En qué se va tu plata, y cómo cambia."
        help={HELP}
      />

      <ReportFilters
        search={chosen}
        view={waiting ? resolveView(chosen, holdings) : view}
        accounts={accounts.accounts}
        currencies={heldCurrencies(accounts)}
        onChange={change}
        onReset={() => navigate({ search: {} })}
      />

      <ActiveFilters
        view={waiting ? resolveView(chosen, holdings) : view}
        search={chosen}
        nameOf={nameOf}
        merchants={byMerchant.groups}
        onChange={change}
      />

      <div
        aria-busy={waiting}
        className={cn(
          "flex flex-col gap-4 transition-opacity duration-150",
          waiting && "opacity-60",
        )}
      >
        {empty ? (
          isWhole(view) ? (
            <NothingHere />
          ) : (
            <NothingFiltered />
          )
        ) : (
          <>
            <HowAmIDoing
              view={view}
              standing={standing}
              allowance={allowanceFor(allowance ?? null, view)}
              hidden={hiddenKeys(chosen.ocultas)}
              onHide={(keys) => change({ ocultas: keys.join(",") || undefined })}
            />

            {comparable ? (
              standing.kind === "run" ? (
                <WhatChanged
                  title="Qué cambió"
                  view={view}
                  search={chosen}
                  now={view.range}
                  before={view.windows[standing.compared[0] ?? 0] ?? null}
                  current={(view.category ? byMerchant : byCategory).groups}
                  // Half a month behind would make every category look new.
                  earlier={
                    standing.since
                      ? []
                      : standing.compared.flatMap(
                          (index) => earlier[index]?.groups ?? [],
                        )
                  }
                  stretches={standing.since ? 0 : standing.compared.length}
                  reference={standing.reference}
                  spent={standing.spent}
                  nameOf={nameOf}
                  onChange={change}
                />
              ) : (
                <ChangedOverMonths
                  view={view}
                  search={chosen}
                  comparison={closedComparison(standing.over)}
                  period={byCategory.groups}
                  spent={standing.spent}
                  nameOf={nameOf}
                  onChange={change}
                />
              )
            ) : null}

            <Explorer
              view={view}
              grouping={chosen.por}
              onChange={change}
              categories={byCategory}
              merchants={byMerchant}
              days={within(daysOf(days, view.currency), view.range)}
              spent={standing.spent}
              fixed={standing.fixed}
              nameOf={nameOf}
            />
          </>
        )}
      </div>
    </div>
  );
}

const HELP: PageHelp = {
  id: "reportes",
  points: [
    "Toca una categoría, un comercio o un día y toda la pantalla habla solo de eso. La «x» lo quita.",
    "Reportes recuerda en este dispositivo cómo lo dejaste. «Volver a este mes» lo borra.",
    "Pasar plata entre tus cuentas no aparece como gasto.",
  ],
};

/* ------------------------------------------------------------------ parts */

/** The last month that closed, against the ones before it. */
function ChangedOverMonths({
  view,
  search,
  comparison,
  period,
  spent,
  nameOf,
  onChange,
}: {
  view: View;
  search: ReportSearch;
  comparison: Comparison | null;
  period: readonly SummaryGroup[];
  spent: string;
  nameOf: (category: string | null) => string;
  onChange: (change: Partial<ReportSearch>) => void;
}) {
  const reads = comparison && closedReads(view, comparison);
  const [now, before] = useSuspenseQueries({
    queries: reads ? Object.values(reads) : [],
  });
  const shared = { view, search, unplacedIn: period, spent, nameOf, onChange };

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

/** The period has movements; the filter is what leaves it empty. */
function NothingFiltered() {
  return (
    <Card lift={false}>
      <h2 className="font-medium">Nada con estos filtros en este periodo</h2>
      <p className="mt-1 text-muted text-sm">
        Quita un filtro de los de arriba, o cambia el periodo.
      </p>
    </Card>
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
