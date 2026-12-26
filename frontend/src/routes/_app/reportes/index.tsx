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
 * The rules live in `@/reports`; this file is composition. Every block reads
 * what it draws, so each one arrives, and fails, on its own.
 */

import { keepPreviousData, type QueryClient, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Bookmark } from "lucide-react";
import { useState } from "react";
import {
  type Account,
  accountsQuery,
  type CategoryOption,
  categoriesQuery,
  merchantQuery,
} from "@/api/queries";
import { useAuth } from "@/auth/AuthContext";
import { PageHeader, type PageHelp } from "@/components/PageHeader";
import { Block } from "@/components/ui/Block";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Sheet } from "@/components/ui/Sheet";
import { currentMonthKey, monthKeyMinus } from "@/lib/dates";
import { isZero } from "@/lib/money";
import { useShown } from "@/lib/shown";
import { categoryLabels, labelFrom } from "@/merchants/categories";
import { ActiveFilters } from "@/reports/ActiveFilters";
import { CashCard } from "@/reports/CashCard";
import { ChangedCard } from "@/reports/ChangedCard";
import { Explorer } from "@/reports/Explorer";
import { HowAmIDoing } from "@/reports/HowAmIDoing";
import { TEXT_LINK } from "@/reports/links";
import { RecapCard } from "@/reports/RecapCard";
import { ReportFilters } from "@/reports/ReportFilters";
import { loadReport, readsFor, recapRead } from "@/reports/reads";
import { recapOf, wantsRecap } from "@/reports/recap";
import { FiltersSkeleton, RingSkeleton, StandingSkeleton } from "@/reports/Skeletons";
import { markRecapSeen, recapSeen, suggestedName } from "@/reports/savedViews";
import { isWhole, type View } from "@/reports/shape";
import { allowanceFor, monthName } from "@/reports/standing";
import { useAllowance, useStanding } from "@/reports/useStanding";
import { Views } from "@/reports/ViewsSheet";
import {
  hiddenKeys,
  lastView,
  parseSearch,
  type ReportSearch,
  rememberView,
  resolveView,
  viewToRestore,
  withChange,
} from "@/reports/view";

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
  // Asked for ahead and not waited for: each block shows its own as it lands,
  // and one that is slow or fails holds up none of the others.
  loader: ({ context, deps }) => {
    void warm(context.queryClient, deps, context.session?.userId).catch(() => null);
  },
  component: ReportsScreen,
});

async function warm(
  client: QueryClient,
  search: ReportSearch,
  userId: string | undefined,
): Promise<void> {
  const [accounts, vocabulary] = await Promise.all([
    client.query({ ...accountsQuery("all"), staleTime: "static" }),
    client.query({ ...categoriesQuery, staleTime: "static" }),
  ]);
  await loadReport(
    client,
    resolveView(search, holdingsOf(accounts, vocabulary)),
    recapFor(userId, search),
  );
}

type Accounts = { accounts: Account[]; net_worth: { currency: string }[] };
type Vocabulary = { categories: CategoryOption[] };

/** The month to recap over this view, or null when there is none to show. */
function recapFor(userId: string | undefined, search: ReportSearch): string | null {
  return userId ? wantsRecap(search, (month) => recapSeen(userId, month)) : null;
}

/** What an address is checked against: what this person really has. */
function holdingsOf(accounts: Accounts, vocabulary: Vocabulary) {
  return { ...accounts, categories: vocabulary.categories.map(({ value }) => value) };
}

function ReportsScreen() {
  const accounts = useQuery(accountsQuery("all"));
  const vocabulary = useQuery(categoriesQuery);
  const [viewing, setViewing] = useState(false);
  /*
   * The two reads the rest is asked for with: which currency, and which
   * categories exist. Until they land the screen is already here, in outline.
   */
  const known = useShown(
    "holdings",
    accounts.data && vocabulary.data
      ? { accounts: accounts.data, vocabulary: vocabulary.data }
      : null,
    [accounts, vocabulary],
  );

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
      <Block bare shown={known} what="tus cuentas" skeleton={<ReportSkeleton />}>
        {({ accounts, vocabulary }) => (
          <Report
            accounts={accounts}
            vocabulary={vocabulary}
            viewing={viewing}
            onViewed={() => setViewing(false)}
          />
        )}
      </Block>
    </div>
  );
}

function ReportSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <FiltersSkeleton />
      <Card lift={false}>
        <StandingSkeleton />
      </Card>
      <Card lift={false}>
        <RingSkeleton />
      </Card>
    </div>
  );
}

function Report({
  accounts,
  vocabulary,
  viewing,
  onViewed,
}: {
  accounts: Accounts;
  vocabulary: Vocabulary;
  viewing: boolean;
  onViewed: () => void;
}) {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const { session } = useAuth();
  const userId = session?.userId;
  const view = resolveView(search, holdingsOf(accounts, vocabulary));
  // Every filter changes this screen in place: nobody asked to go to its top.
  const change = (patch: Partial<ReportSearch>) =>
    navigate({ search: (old) => withChange(old, patch), resetScroll: false });
  /*
   * Every category on this screen arrives as a value and nothing else — a
   * summary bucket's label *is* its key — so one this person wrote would read
   * as `custom:mascotas` in a legend without their own name for it.
   */
  const labels = categoryLabels(vocabulary.categories);
  const nameOf = (category: string | null) =>
    category === null ? "Sin comercio" : labelFrom(labels, category);

  // Only for the name of the one picked, which the list before it already had.
  const { data: byMerchant } = useQuery({
    ...readsFor(view).merchants,
    placeholderData: keepPreviousData,
  });
  const listed = byMerchant?.groups.find(({ key }) => key === view.merchantId)?.label;
  // A period without it, a saved view or a link does not bring its name.
  const { data: named } = useQuery({
    ...merchantQuery(view.merchantId ?? ""),
    enabled: view.merchantId !== undefined && listed === undefined,
  });
  const merchant = listed ?? (view.merchantId ? named?.display_name : undefined);
  const about =
    (view.merchantId && merchant) ||
    (view.category ? nameOf(view.category) : undefined);

  const standing = useStanding(view, about);
  const plan = useAllowance(view);
  const figures = standing.state === "ready" ? standing.value?.figures : undefined;
  const empty =
    figures !== undefined && isZero(figures.spent) && isZero(figures.incoming);
  // Every merchant is one row and every day has nothing before it.
  const comparable = !view.merchantId && !view.day;
  // Over several months the columns above already say this of a filter.
  const cash = view.mode === "run" || (!view.category && !view.merchantId);
  const half = (alone: boolean) => (alone ? "lg:col-span-2" : undefined);

  return (
    <div className="flex flex-col gap-6">
      {userId ? (
        <MonthRecap userId={userId} view={view} search={search} nameOf={nameOf} />
      ) : null}

      <ReportFilters
        search={search}
        view={view}
        accounts={accounts.accounts}
        currencies={accounts.net_worth.map((entry) => entry.currency)}
        onChange={change}
        onReset={() => navigate({ search: {}, resetScroll: false })}
      />

      <ActiveFilters
        view={view}
        search={search}
        nameOf={nameOf}
        merchant={merchant}
        onChange={change}
      />

      {empty ? (
        !isWhole(view) ? (
          <NothingFiltered />
        ) : standing.value?.lived ? (
          <NothingYet search={search} running={view.running && view.month !== null} />
        ) : (
          <NothingHere />
        )
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Block
            shown={standing}
            what="cómo vas"
            skeleton={<StandingSkeleton />}
            className="lg:col-span-2"
          >
            {({ view, figures, bills }) => (
              <HowAmIDoing
                view={view}
                standing={figures}
                bills={bills}
                allowance={allowanceFor(plan.data, view)}
                planning={plan.waiting && isWhole(view) && !view.accountId}
                hidden={hiddenKeys(search.ocultas)}
                onHide={(keys) => change({ ocultas: keys.join(",") || undefined })}
              />
            )}
          </Block>

          <Explorer
            view={view}
            about={about}
            grouping={search.por}
            onChange={change}
            nameOf={nameOf}
            className="lg:col-span-2"
          />

          {cash ? (
            <CashCard view={view} about={about} className={half(!comparable)} />
          ) : null}
          {comparable ? (
            <ChangedCard
              view={view}
              search={search}
              standing={standing}
              nameOf={nameOf}
              onChange={change}
              className={half(!cash)}
            />
          ) : null}
        </div>
      )}

      <Sheet open={viewing} onClose={onViewed} title="Tus vistas">
        {userId ? (
          <Views
            userId={userId}
            search={search}
            suggestion={suggestedName(search, {
              category: view.category && nameOf(view.category),
              merchant,
              account: accounts.accounts.find(({ id }) => id === view.accountId)?.name,
            })}
            onOpen={(search) => {
              onViewed();
              navigate({ search });
            }}
          />
        ) : null}
      </Sheet>
    </div>
  );
}

/** The month that closed, over the first week of the next. Without it, nothing. */
function MonthRecap({
  userId,
  view,
  search,
  nameOf,
}: {
  userId: string;
  view: View;
  search: ReportSearch;
  nameOf: (category: string | null) => string;
}) {
  const [closed, setClosed] = useState(false);
  const month = closed ? null : recapFor(userId, search);
  const enabled = month !== null;
  const groups = useQuery({ ...recapRead(view, month ?? currentMonthKey()), enabled });
  const lived = useQuery({ ...readsFor(view).lived, enabled });
  if (month === null || groups.isError || lived.isError) return null;
  if (!groups.data || !lived.data) {
    return <div aria-hidden className="shimmer h-40 rounded-card bg-surface-raised" />;
  }
  const recap = recapOf({
    month,
    lived: lived.data,
    categories: groups.data,
    currency: view.currency,
  });
  if (!recap) return null;

  return (
    <div className="reveal">
      <RecapCard
        recap={recap}
        currency={view.currency}
        previousName={monthName(monthKeyMinus(recap.month, 1))}
        nameOf={nameOf}
        onClose={() => {
          setClosed(true);
          markRecapSeen(userId, recap.month);
        }}
      />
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

/** An empty period, for somebody who has others with something in them. */
function NothingYet({ search, running }: { search: ReportSearch; running: boolean }) {
  return (
    <Card lift={false}>
      <h2 className="font-medium">
        {running
          ? "Todavía no hay movimientos este mes"
          : "Sin movimientos en este periodo"}
      </h2>
      <Link
        to="/reportes"
        search={withChange(search, {
          periodo: running ? "mes-pasado" : undefined,
          from: undefined,
          to: undefined,
        })}
        className={TEXT_LINK}
      >
        {running ? "Ver el mes pasado" : "Ver este mes"}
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
