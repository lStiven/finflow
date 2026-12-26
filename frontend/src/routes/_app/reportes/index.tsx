/**
 * Reportes — what the money did over a window the reader chooses.
 *
 * The dashboard answers "how am I doing right now" and is fixed to this
 * month. This screen answers the questions that need a *period*: what changed
 * against the stretch before it, where it goes period after period, and which
 * few categories and merchants actually move the total.
 *
 * Two rules shape the whole thing. **One filter row scopes everything below
 * it**, so every figure on screen describes the same window and the numbers
 * always agree with each other. And **one currency drives the screen**,
 * because nothing in the backend converts between two — which is also what
 * makes ranking by amount answerable at all.
 *
 * The shaping lives in `@/reports/shape`; this file is composition.
 */

import { useSuspenseQuery } from "@tanstack/react-query";
import {
  createFileRoute,
  Link,
  redirect,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Scale,
  Tags,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import {
  accountsQuery,
  categoriesQuery,
  summaryQuery,
  type Transaction,
  transactionsQuery,
  trendQuery,
} from "@/api/queries";
import { useAuth } from "@/auth/AuthContext";
import { Change } from "@/components/Change";
import { CountUpMoney } from "@/components/CountUpMoney";
import { Columns } from "@/components/charts/Columns";
import { categoryTone, SPENDING_FILL } from "@/components/charts/palette";
import { RankedBars } from "@/components/charts/RankedBars";
import { Sparkline } from "@/components/charts/Sparkline";
import { Money } from "@/components/Money";
import { PageHeader, type PageHelp } from "@/components/PageHeader";
import { Card } from "@/components/ui/Card";
import { StatTile } from "@/components/ui/StatTile";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import { describeRange, describeWhen } from "@/lib/periods";
import { categoryLabels, labelFrom } from "@/merchants/categories";
import { ReportFilters } from "@/reports/ReportFilters";
import {
  bandsOf,
  bucketDrilldown,
  bucketsOf,
  cashflowSeries,
  drilldown,
  elapsedDays,
  figures,
  netOf,
  perDay,
  rankedRows,
  type View,
  WEEKDAYS,
  weekdaySeries,
} from "@/reports/shape";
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

/** Six is where a ranked list stops being scannable; the rest becomes "Otros". */
const TOP_ROWS = 6;
/** Five bands plus a remainder — the ceiling a stack stays readable at. */
const TREND_BANDS = 5;
const BIGGEST = 5;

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
    const reads = queriesFor(resolveView(deps, accounts));

    // `staleTime: "static"` so coming back paints from cache instead of
    // blocking the route on every read again.
    const cached = { staleTime: "static" } as const;
    return Promise.all([
      context.queryClient.query({ ...reads.totals, ...cached }),
      context.queryClient.query({ ...reads.totalsBefore, ...cached }),
      context.queryClient.query({ ...reads.categories, ...cached }),
      context.queryClient.query({ ...reads.categoriesBefore, ...cached }),
      context.queryClient.query({ ...reads.cashflow, ...cached }),
      context.queryClient.query({ ...reads.overTime, ...cached }),
      context.queryClient.query({ ...reads.merchants, ...cached }),
      context.queryClient.query({ ...reads.weekday, ...cached }),
      context.queryClient.query({ ...reads.biggest, ...cached }),
      context.queryClient.query(categoriesQuery),
    ]);
  },
  component: ReportsScreen,
});

/** Every currency this person actually holds, in the order net worth reports. */
function heldCurrencies(accounts: { net_worth: { currency: string }[] }): string[] {
  return accounts.net_worth.map((entry) => entry.currency);
}

/**
 * The reads behind the screen, in one place so the loader prefetches
 * exactly what the component subscribes to.
 *
 * Every one carries the same window, currency and account, which is what
 * makes the figures agree with each other. `transfers: "exclude"` is on all
 * of them for the same reason: money moved between the owner's own accounts
 * is neither spending nor income, and counting it would report a card payment
 * as the period's largest expense and again as income on the card.
 *
 * The earlier window is read on its own instead of with the API's `compare`,
 * whose window is the days just before and not the same days: see
 * `sameDaysBefore`.
 */
function queriesFor(view: View) {
  const { range, previous, currency, accountId, interval } = view;
  const scope = {
    from: range.from,
    to: range.to,
    currency,
    account_id: accountId,
    transfers: "exclude" as const,
  };
  const spending = { ...scope, direction: "outgoing" as const };

  const earlier = { from: previous.from, to: previous.to };

  return {
    // Grouped by month only to reach `totals`: it is the one grouping the API
    // answers without reading the merchant list.
    totals: summaryQuery("month", scope),
    totalsBefore: summaryQuery("month", { ...scope, ...earlier }),
    categories: summaryQuery("category", { ...spending, order: "amount" }),
    categoriesBefore: summaryQuery("category", {
      ...spending,
      ...earlier,
      order: "amount",
    }),
    cashflow: trendQuery({ ...scope, interval, dimension: "none" }),
    overTime: trendQuery({
      ...spending,
      interval,
      dimension: "category",
      series: TREND_BANDS,
      order: "amount",
    }),
    merchants: summaryQuery("merchant", {
      ...spending,
      order: "amount",
      top: TOP_ROWS,
    }),
    weekday: summaryQuery("weekday", spending),
    biggest: transactionsQuery({ ...spending, sort: "amount", limit: BIGGEST }),
  };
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
  const next = useRouterState({
    select: (state) =>
      state.status === "pending" && state.location.pathname === Route.to
        ? state.location.search
        : null,
  });
  const chosen = next ? parseSearch(next) : search;
  const change = (patch: Partial<ReportSearch>) =>
    navigate({ search: withChange(chosen, patch) });
  const reads = queriesFor(view);

  const { data: period } = useSuspenseQuery(reads.totals);
  const { data: periodBefore } = useSuspenseQuery(reads.totalsBefore);
  const { data: byCategory } = useSuspenseQuery(reads.categories);
  const { data: byCategoryBefore } = useSuspenseQuery(reads.categoriesBefore);
  const { data: flow } = useSuspenseQuery(reads.cashflow);
  const { data: trend } = useSuspenseQuery(reads.overTime);
  const { data: byMerchant } = useSuspenseQuery(reads.merchants);
  const { data: byWeekday } = useSuspenseQuery(reads.weekday);
  const { data: largest } = useSuspenseQuery(reads.biggest);
  /*
   * Every category on this screen arrives as a value and nothing else — a
   * summary bucket's label *is* its key — so one this person wrote would read
   * as `custom:mascotas` in a legend without their own name for it.
   */
  const { data: vocabulary } = useSuspenseQuery(categoriesQuery);
  const labels = categoryLabels(vocabulary.categories);

  const { currency, range, interval } = view;
  const than = `que ${describeWhen(view.previous)}`;
  const now = figures(period.totals, currency);
  const before = figures(periodBefore.totals, currency);

  // Built once and handed to both the legend and the chart: two calls would
  // rank and colour the same bands twice on every render.
  const bands = bandsOf(trend, (value) => labelFrom(labels, value));

  // Legends are controls: hover holds one series in focus, a press hides it.
  const hidden = hiddenKeys(chosen.ocultas);
  const [focusBand, setFocusBand] = useState<string | null>(null);
  const flowSeries = cashflowSeries(flow);
  // The runs behind the tiles: what each figure did across the period, so a
  // total also says whether it was steady or one bad week.
  const incomingRun = flowSeries[0]?.points.map((point) => point.value) ?? [];
  const outgoingRun = flowSeries[1]?.points.map((point) => point.value) ?? [];
  const netRun = incomingRun.map((value, index) => value - (outgoingRun[index] ?? 0));
  const paceRun = outgoingRun.reduce<number[]>((run, value) => {
    run.push((run[run.length - 1] ?? 0) + value);
    return run;
  }, []);
  const shownFlow = flowSeries.filter((band) => !hidden.includes(band.key));
  const shownBands = bands.filter((band) => !hidden.includes(band.key));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Reportes"
        lead="En qué se va tu plata, y cómo cambia periodo a periodo."
        help={HELP}
        actions={
          <Link
            to="/reportes/categoria"
            search={categorySearch(chosen)}
            className="press inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3.5 text-sm hover:border-cyan/40 hover:text-text"
          >
            <Tags className="size-4 text-cyan" aria-hidden />
            Por categoría
          </Link>
        }
      />

      <ReportFilters
        search={chosen}
        view={next ? resolveView(chosen, accounts) : view}
        accounts={accounts.accounts}
        currencies={heldCurrencies(accounts)}
        onChange={change}
        onReset={() => navigate({ search: {} })}
      />

      <div
        aria-busy={next !== null}
        className={cn(
          "flex flex-col gap-6 transition-opacity duration-150",
          next && "opacity-60",
        )}
      >
        {now === null ? (
          <NothingHere />
        ) : (
          <>
            <section
              aria-label="Cifras del periodo"
              className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              <StatTile
                label="Gastos"
                icon={ArrowUpRight}
                hue="accent"
                to={{
                  to: "/transacciones",
                  search: drilldown(view, { direction: "outgoing" }),
                }}
                caption={
                  <Compared
                    delta={
                      <Change
                        previous={before?.outgoing}
                        current={now.outgoing}
                        currency={currency}
                        lowerIsBetter
                        than={than}
                      />
                    }
                    previous={before?.outgoing}
                    currency={currency}
                  />
                }
                chart={<Sparkline values={outgoingRun} className="text-accent" />}
              >
                <CountUpMoney
                  amount={now.outgoing}
                  currency={currency}
                  size="md"
                  tone="negative"
                />
              </StatTile>

              <StatTile
                label="Ingresos"
                icon={ArrowDownLeft}
                hue="green"
                to={{
                  to: "/transacciones",
                  search: drilldown(view, { direction: "incoming" }),
                }}
                caption={
                  <Compared
                    delta={
                      <Change
                        previous={before?.incoming}
                        current={now.incoming}
                        currency={currency}
                        than={than}
                      />
                    }
                    previous={before?.incoming}
                    currency={currency}
                  />
                }
                chart={<Sparkline values={incomingRun} className="text-incoming" />}
              >
                <CountUpMoney
                  amount={now.incoming}
                  currency={currency}
                  size="md"
                  tone="positive"
                />
              </StatTile>

              <StatTile
                label="Balance"
                icon={Scale}
                hue="cyan"
                // Both directions, which is what a balance is made of.
                to={{ to: "/transacciones", search: drilldown(view) }}
                caption={
                  <Compared
                    delta={
                      <span className="text-faint">
                        {netOf(now) >= 0
                          ? "Te quedó a favor"
                          : "Gastaste más de lo que entró"}
                      </span>
                    }
                    previous={before?.net}
                    currency={currency}
                  />
                }
                chart={<Sparkline values={netRun} className="text-cyan" />}
              >
                <CountUpMoney
                  amount={now.net}
                  currency={currency}
                  size="md"
                  signed
                  tone={netOf(now) >= 0 ? "positive" : "negative"}
                />
              </StatTile>

              <StatTile
                label="Gasto diario"
                icon={CalendarDays}
                hue="violet"
                caption={
                  <Compared
                    delta={
                      <span className="text-faint">
                        Promedio en {elapsedDays(range)} días
                      </span>
                    }
                    currency={currency}
                  />
                }
                chart={<Sparkline values={paceRun} className="text-violet" />}
              >
                <CountUpMoney
                  amount={perDay(now.outgoing, range)}
                  currency={currency}
                  size="md"
                />
              </StatTile>
            </section>

            <div className="grid grid-cols-1 gap-4 [&>*]:min-w-0 lg:grid-cols-2">
              <Panel
                title="Flujo de caja"
                hint="Lo que entró contra lo que salió, periodo a periodo."
              >
                <Legend
                  entries={flowSeries.map((band) => ({
                    key: band.key,
                    label: band.label,
                    tone: band.tone,
                  }))}
                  hidden={hidden}
                  onToggle={(key) =>
                    change({ ocultas: toggled(hidden, key, flowSeries) })
                  }
                />
                <Columns
                  key={shownFlow.map((band) => band.key).join()}
                  mode="grouped"
                  buckets={bucketsOf(flow, interval)}
                  series={shownFlow}
                  currency={currency}
                  caption="Ingresos y gastos por periodo"
                  movementsOf={(index) => {
                    const bucket = flow.buckets[index];
                    return bucket ? bucketDrilldown(view, bucket) : null;
                  }}
                />
              </Panel>

              <Panel
                title="Gastos por categoría"
                hint={
                  before === null
                    ? "En qué se fue la plata este periodo."
                    : `Comparado con ${describeRange(view.previous)}.`
                }
              >
                <Link
                  to="/reportes/categoria"
                  search={categorySearch(chosen)}
                  className="-my-2 inline-flex min-h-11 items-center gap-1.5 self-start text-cyan text-xs hover:underline"
                >
                  Ver una categoría en detalle
                  <ArrowRight className="size-3.5" aria-hidden />
                </Link>
                <RankedBars
                  rows={rankedRows(byCategory, {
                    view,
                    before: before === null ? undefined : byCategoryBefore,
                    top: TOP_ROWS,
                    tone: categoryTone,
                    label: (group) =>
                      group.key === null
                        ? "Sin comercio"
                        : labelFrom(labels, group.key),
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
            </div>

            <Panel
              title="En qué se va, periodo a periodo"
              hint="Cada banda es una categoría. Se ordenan una sola vez sobre todo el rango, así que la pila es comparable de una barra a otra."
            >
              <Legend
                entries={bands.map((band) => ({
                  key: band.key,
                  label: band.label,
                  tone: band.tone,
                }))}
                hidden={hidden}
                onToggle={(key) => change({ ocultas: toggled(hidden, key, bands) })}
                onFocusKey={setFocusBand}
              />
              <Columns
                key={shownBands.map((band) => band.key).join()}
                mode="stacked"
                highlight={focusBand}
                buckets={bucketsOf(trend, interval)}
                series={shownBands}
                currency={currency}
                caption="Gasto por categoría y periodo"
                movementsOf={(index) => {
                  const bucket = trend.buckets[index];
                  return bucket
                    ? bucketDrilldown(view, bucket, { direction: "outgoing" })
                    : null;
                }}
              />
            </Panel>

            <div className="grid grid-cols-1 gap-4 [&>*]:min-w-0 lg:grid-cols-2">
              <Panel
                title="Dónde más gastas"
                hint="Los comercios que más pesan en el periodo."
              >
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

              <Panel title="Por día de la semana" hint="Cuándo se te va la plata.">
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

            <Panel
              title="Tus mayores gastos"
              hint="Los movimientos más grandes del periodo, de uno en uno."
            >
              <Biggest transactions={largest.transactions} />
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
    "Toca una categoría para abrir su reporte, y una cifra o una columna para ver sus movimientos.",
    "Reportes recuerda en este dispositivo cómo lo dejaste. «Volver a este mes» lo borra.",
    "Pasar plata entre tus cuentas no aparece como gasto.",
  ],
};

/* ------------------------------------------------------------------ parts */

function Panel({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <Card lift={false} className="flex flex-col gap-4">
      <div>
        <h2 className="font-medium text-base">{title}</h2>
        <p className="mt-1 text-faint text-sm">{hint}</p>
      </div>
      {children}
    </Card>
  );
}

/**
 * Identity, said in text as well as in colour.
 *
 * Always present once there are two bands: colour alone is not an identity
 * channel everybody has.
 */
function toggled(hidden: string[], key: string, all: { key: string }[]): string {
  const shown = all.filter((band) => !hidden.includes(band.key));
  const next = hidden.includes(key)
    ? hidden.filter((entry) => entry !== key)
    : // The last visible series stays: an empty chart explains nothing.
      shown.length > 1
      ? [...hidden, key]
      : hidden;
  return next.join(",");
}

function Legend({
  entries,
  hidden = [],
  onToggle,
  onFocusKey,
}: {
  entries: { key?: string; label: string; tone: string }[];
  hidden?: string[];
  onToggle?: (key: string) => void;
  onFocusKey?: (key: string | null) => void;
}) {
  if (entries.length < 2) return null;

  return (
    <ul className="-mt-1 flex flex-wrap gap-x-1 gap-y-1">
      {entries.map((entry) => {
        const key = entry.key ?? entry.label;
        const off = hidden.includes(key);
        return (
          // Keyed by the band's own key where there is one: two bands can
          // share a label, and a duplicate React key drops one of them.
          <li key={key}>
            <label
              onPointerEnter={() => onFocusKey?.(key)}
              onPointerLeave={() => onFocusKey?.(null)}
              className={cn(
                "flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-xs transition-colors duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent hover:bg-surface-raised active:bg-surface-raised",
                off ? "text-faint line-through" : "text-muted",
              )}
            >
              <input
                type="checkbox"
                checked={!off}
                onChange={() => onToggle?.(key)}
                onFocus={() => onFocusKey?.(key)}
                onBlur={() => onFocusKey?.(null)}
                className="sr-only"
              />
              <span
                aria-hidden
                className={cn(
                  "size-2 shrink-0 rounded-full transition-opacity duration-150",
                  entry.tone,
                  off && "opacity-30",
                )}
              />
              {entry.label}
            </label>
          </li>
        );
      })}
    </ul>
  );
}

/** What the tile's figure was before, said once under the change. */
function Compared({
  delta,
  previous,
  currency,
}: {
  delta: ReactNode;
  previous?: string;
  currency: string;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      {delta}
      {previous !== undefined ? (
        <span className="text-faint">
          Antes{" "}
          <Money
            amount={previous}
            currency={currency}
            size="sm"
            className="text-xs text-muted"
          />
        </span>
      ) : null}
    </div>
  );
}

function Biggest({ transactions }: { transactions: Transaction[] }) {
  if (transactions.length === 0) {
    return (
      <p className="py-6 text-center text-muted text-sm">
        No hay gastos registrados en este periodo.
      </p>
    );
  }

  return (
    <ol className="-mx-2 flex flex-col">
      {transactions.map((movement, index) => (
        <li key={movement.id}>
          <Link
            to="/transacciones/$transactionId"
            params={{ transactionId: movement.id }}
            className="flex items-center gap-3 rounded-xl px-2 py-2 transition-colors duration-150 hover:bg-surface-raised"
          >
            <span
              aria-hidden
              className="grid size-7 shrink-0 place-items-center rounded-lg bg-surface-raised text-faint text-xs tabular"
            >
              {index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm">
                {movement.merchant?.display_name ?? movement.counterparty}
              </p>
              <p className="truncate text-faint text-xs">
                {formatDate(movement.occurred_at)}
              </p>
            </div>
            <Money amount={movement.amount} currency={movement.currency} size="sm" />
          </Link>
        </li>
      ))}
    </ol>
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
