/**
 * One category, in depth: what it cost this month, against the months before,
 * where it went, and the movements behind it.
 *
 * Transacciones can already filter by category, and that answers «which
 * movements». This answers «how am I doing on it»: a total that means
 * something next to last month and to a real average, a run of six months to
 * see the shape, the merchants it went to, and the cap if there is one. Every
 * figure links to the list behind it, so nothing here is a dead end.
 *
 * No endpoint of its own: four reads the API already answers, each filtered to
 * the category, the month and the currency, with transfers left out — moving
 * money between one's own accounts is not spending on anything.
 */

import { keepPreviousData, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ChevronLeft, ChevronRight, Tag } from "lucide-react";
import { accountsQuery, categoriesQuery, summaryQuery } from "@/api/queries";
import { PageHeader } from "@/components/PageHeader";
import { Card } from "@/components/ui/Card";
import { Select } from "@/components/ui/Select";
import { currentMonthKey, formatMonthKey, monthKeyMinus } from "@/lib/dates";
import { categoryLabel, categoryLabels, labelFrom } from "@/merchants/categories";
import { CategoryDetail, FiguresSkeleton } from "@/reports/CategoryDetail";
import { AccountSelect, CurrencySelect, PeriodSelect } from "@/reports/ReportFilters";
import {
  type CategorySearch,
  categoryPeriod,
  parseCategorySearch,
  resolveView,
} from "@/reports/view";

export const Route = createFileRoute("/_app/reportes/categoria")({
  validateSearch: parseCategorySearch,
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.query({ ...accountsQuery("all"), staleTime: "static" }),
      context.queryClient.query(categoriesQuery),
    ]),
  component: CategoryScreen,
});

function CategoryScreen() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const { data: accounts } = useSuspenseQuery(accountsQuery("all"));
  const { data: categories } = useSuspenseQuery(categoriesQuery);
  const labels = categoryLabels(categories.categories);
  // Its account and its currency are the ones Reportes reads the same way.
  const { currency, accountId } = resolveView(search, accounts);
  const thisMonth = currentMonthKey();
  const { range, month } = categoryPeriod(search);

  // Untold which one, the month's biggest — something to look at, not a form.
  // Never suspends: changing the month must not blank the screen.
  const { data: ranking } = useQuery({
    ...summaryQuery("category", {
      from: range.from,
      to: range.to,
      currency,
      account_id: accountId,
      direction: "outgoing",
      transfers: "exclude",
      order: "amount",
      top: 1,
    }),
    placeholderData: keepPreviousData,
    enabled: search.c === undefined,
  });
  // Undefined only while the ranking that picks one is still on its way.
  const category =
    search.c ??
    (ranking
      ? (ranking.groups[0]?.key ?? categories.categories[0]?.value ?? "")
      : undefined);

  const go = (next: CategorySearch) =>
    navigate({
      search: (old: CategorySearch) => ({ ...old, ...next }),
      replace: true,
      resetScroll: false,
    });

  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/reportes"
        className="-my-2 flex min-h-11 items-center gap-1.5 self-start text-muted text-xs transition-colors hover:text-text"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        Reportes
      </Link>

      <PageHeader
        title="Por categoría"
        lead="Cuánto se va en una categoría, frente a los meses anteriores y en qué comercios."
      />

      <section
        aria-label="Qué se muestra"
        className="flex flex-wrap items-center gap-2"
      >
        <Select
          variant="pill"
          icon={Tag}
          label="Categoría"
          value={category ?? ""}
          onChange={(event) => go({ c: event.target.value })}
          options={categories.categories.map((option) => ({
            value: option.value,
            label: categoryLabel(option.value, option.label),
          }))}
        />
        <div className="flex items-center gap-2">
          <PeriodSelect
            value={
              month === null ? (search.periodo ?? "") : month === thisMonth ? "mes" : ""
            }
            named={
              month !== null && month !== thisMonth ? formatMonthKey(month) : undefined
            }
            onChange={(periodo) =>
              go({ periodo: periodo === "mes" ? undefined : periodo, mes: undefined })
            }
            only={(id) => id !== "custom" || search.periodo === "custom"}
          />
          {month === null ? null : (
            <MonthSteps
              month={month}
              latest={thisMonth}
              onChange={(next) =>
                go({ periodo: undefined, mes: next === thisMonth ? undefined : next })
              }
            />
          )}
        </div>
        <AccountSelect
          accounts={accounts.accounts}
          value={accountId}
          onChange={(cuenta) => go({ cuenta })}
        />
        <CurrencySelect
          currencies={accounts.net_worth.map((entry) => entry.currency)}
          value={currency}
          onChange={(moneda) => go({ moneda })}
        />
      </section>

      {category === undefined ? (
        <div aria-busy>
          <div aria-hidden>
            <FiguresSkeleton />
          </div>
          <span role="status" className="sr-only">
            Buscando la categoría con más gasto
          </span>
        </div>
      ) : category === "" ? (
        <Card lift={false}>
          <p className="py-6 text-center text-muted text-sm">
            Todavía no hay categorías con gasto.
          </p>
        </Card>
      ) : (
        <CategoryDetail
          asked={{
            category,
            label: labelFrom(labels, category),
            month,
            range,
            currency,
            accountId,
          }}
          accounts={accounts.accounts}
        />
      )}
    </div>
  );
}

/** One month back or forward, never past the current one. */
function MonthSteps({
  month,
  latest,
  onChange,
}: {
  month: string;
  latest: string;
  onChange: (month: string) => void;
}) {
  const next = nextMonthKey(month);
  const step =
    "press grid size-11 place-items-center rounded-xl border border-line bg-surface text-muted hover:border-cyan/40 hover:text-text disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => onChange(monthKeyMinus(month, 1))}
        aria-label="Mes anterior"
        className={step}
      >
        <ChevronLeft className="size-4" aria-hidden />
      </button>
      <button
        type="button"
        onClick={() => onChange(next)}
        disabled={next > latest}
        aria-label="Mes siguiente"
        className={step}
      >
        <ChevronRight className="size-4" aria-hidden />
      </button>
    </div>
  );
}

function nextMonthKey(key: string): string {
  const [year, month] = key.split("-").map(Number);
  if (!year || !month) return key;

  return month === 12
    ? `${year + 1}-01`
    : `${year}-${String(month + 1).padStart(2, "0")}`;
}
