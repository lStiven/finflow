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
import { ArrowRight, Bookmark } from "lucide-react";
import { useState } from "react";
import {
  type Account,
  accountsQuery,
  allowanceQuery,
  categoriesQuery,
  type SummaryGroup,
} from "@/api/queries";
import { useAuth } from "@/auth/AuthContext";
import { PageHeader, type PageHelp } from "@/components/PageHeader";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Sheet } from "@/components/ui/Sheet";
import { cn } from "@/lib/cn";
import { currentMonthKey, monthKeyMinus } from "@/lib/dates";
import { isZero } from "@/lib/money";
import { categoryLabels, labelFrom } from "@/merchants/categories";
import { useAskedSearch } from "@/navigation/useAskedSearch";
import { ActiveFilters } from "@/reports/ActiveFilters";
import { daysOf } from "@/reports/days";
import { Explorer } from "@/reports/Explorer";
import { HowAmIDoing, TEXT_LINK } from "@/reports/HowAmIDoing";
import { RecapCard } from "@/reports/RecapCard";
import { ReportFilters } from "@/reports/ReportFilters";
import { closedReads, loadReport, readsFor, recapRead } from "@/reports/reads";
import { recapOf, wantsRecap } from "@/reports/recap";
import { markRecapSeen, recapSeen, suggestedName } from "@/reports/savedViews";
import { isWhole, type View } from "@/reports/shape";
import {
  allowanceFor,
  type Comparison,
  closedComparison,
  monthName,
  monthsStanding,
  runStanding,
  usableBills,
  within,
} from "@/reports/standing";
import { Views } from "@/reports/ViewsSheet";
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
      recapFor(context.session?.userId, deps),
    );
  },
  component: ReportsScreen,
});

/** The month to recap over this view, or null when there is none to show. */
function recapFor(userId: string | undefined, search: ReportSearch): string | null {
  return userId ? wantsRecap(search, (month) => recapSeen(userId, month)) : null;
}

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
  const { session } = useAuth();
  const userId = session?.userId;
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
  const [closedRecap, setClosedRecap] = useState(false);
  const recapped = closedRecap ? null : recapFor(userId, search);
  const { data: recapGroups } = useQuery({
    ...recapRead(view, recapped ?? currentMonthKey()),
    enabled: recapped !== null,
  });
  const recap =
    recapped && recapGroups
      ? recapOf({
          month: recapped,
          lived,
          categories: recapGroups,
          currency: view.currency,
        })
      : null;
  const [viewing, setViewing] = useState(false);

  const empty = isZero(standing.spent) && isZero(standing.incoming);
  // Every merchant is one row and every day has nothing before it.
  const comparable = !view.merchantId && !view.day;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Reportes"
        lead="En qué se va tu plata, y cómo cambia."
        help={HELP}
        actions={
          <Button
            variant="ghost"
            onClick={() => setViewing(true)}
            className="min-h-11 py-2"
          >
            <Bookmark className="size-4 text-cyan" aria-hidden />
            Vistas
          </Button>
        }
      />

      {recap ? (
        <RecapCard
          recap={recap}
          currency={view.currency}
          previousName={monthName(monthKeyMinus(recap.month, 1))}
          nameOf={nameOf}
          onClose={() => {
            setClosedRecap(true);
            if (userId) markRecapSeen(userId, recap.month);
          }}
        />
      ) : null}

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
          !isWhole(view) ? (
            <NothingFiltered />
          ) : lived.groups.length > 0 ? (
            <NothingYet />
          ) : (
            <NothingHere />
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

      <Sheet open={viewing} onClose={() => setViewing(false)} title="Tus vistas">
        {userId ? (
          <Views
            userId={userId}
            search={chosen}
            suggestion={suggestedName(chosen, {
              category: view.category && nameOf(view.category),
              merchant,
              account: accounts.accounts.find(({ id }) => id === view.accountId)?.name,
            })}
            onOpen={(search) => {
              setViewing(false);
              navigate({ search });
            }}
          />
        ) : null}
      </Sheet>
    </div>
  );
}

const HELP: PageHelp = {
  id: "reportes",
  points: [
    "Toca una categoría, un comercio o un día y toda la pantalla habla solo de eso. La «x» lo quita.",
    "Reportes recuerda en este dispositivo cómo lo dejaste. «Volver a este mes» lo borra.",
    "En «Vistas» le pones nombre a lo que miras seguido. Pasar plata entre tus cuentas no aparece como gasto.",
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

/** The first days of a month, for somebody who has others behind. */
function NothingYet() {
  return (
    <Card lift={false}>
      <h2 className="font-medium">Todavía no hay movimientos en este periodo</h2>
      <Link to="/reportes" search={{ periodo: "mes-pasado" }} className={TEXT_LINK}>
        Ver el mes pasado
        <ArrowRight className="size-3.5" aria-hidden />
      </Link>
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
