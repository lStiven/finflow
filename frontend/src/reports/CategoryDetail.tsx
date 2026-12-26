/**
 * A category taken apart: its figures, its months, its merchants and its
 * latest movements, each arriving on its own.
 */

import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  CalendarRange,
  Hash,
  Sigma,
  Store,
  type Tag,
  Target,
} from "lucide-react";
import {
  type Account,
  budgetsQuery,
  type Currency,
  type Summary,
  summaryQuery,
  transactionsQuery,
  trendQuery,
} from "@/api/queries";
import { Change } from "@/components/Change";
import { Columns } from "@/components/charts/Columns";
import {
  categoryTone,
  REMAINDER_FILL,
  SPENDING_FILL,
} from "@/components/charts/palette";
import { RankedBars, type RankedRow } from "@/components/charts/RankedBars";
import { Money } from "@/components/Money";
import { Block } from "@/components/ui/Block";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/cn";
import {
  currentMonthKey,
  dayStringOf,
  formatDayMonth,
  formatMonthKey,
  monthKeyMinus,
  monthKeyOf,
  monthRange,
} from "@/lib/dates";
import { dividedBy, isZero, toChartValue } from "@/lib/money";
import { describeWhen, type Range, sameDaysBefore } from "@/lib/periods";
import { useShown } from "@/lib/shown";
import {
  averageMonth,
  categoryStats,
  dearestMonth,
  type MonthFigure,
  monthlyOutgoing,
  monthsInside,
  wholeMonthsIn,
} from "@/reports/category";
import { CashSkeleton, RowsSkeleton } from "@/reports/Skeletons";
import { bucketsOf } from "@/reports/shape";

/** How many months the run shows, the chosen one included. */
const MONTHS = 6;
/** The merchants it ranks before folding the rest into «Otros». */
const TOP_MERCHANTS = 6;
/** The movements listed under the figures; the rest are one link away. */
const LISTED = 10;

/** «octubre», or «octubre de 2025» when it is not this year's. */
function monthLabel(key: string, thisMonth: string): string {
  const full = formatMonthKey(key);

  return key.slice(0, 4) === thisMonth.slice(0, 4)
    ? (full.split(" ")[0] ?? full)
    : full;
}

/** What the whole screen is about. */
export type Asked = {
  category: string;
  label: string;
  /** The one month on screen, or null when the period is longer or custom. */
  month: string | null;
  range: Range;
  currency: Currency;
  accountId: string | undefined;
};

const scopeOf = ({ category, currency, accountId }: Asked) => ({
  category,
  currency,
  account_id: accountId,
  direction: "outgoing" as const,
  transfers: "exclude" as const,
});

/** Six months at least, and every month of a longer period. */
function runQuery(asked: Asked) {
  const { range } = asked;
  const from = Math.min(
    monthRange(monthKeyMinus(monthKeyOf(range.to - 1), MONTHS - 1))?.from ?? range.from,
    monthRange(monthKeyOf(range.from))?.from ?? range.from,
  );
  return trendQuery({ ...scopeOf(asked), from, to: range.to, interval: "month" });
}

const merchantsQuery = (asked: Asked) =>
  summaryQuery("merchant", {
    ...scopeOf(asked),
    from: asked.range.from,
    to: asked.range.to,
    order: "amount",
    top: TOP_MERCHANTS,
  });

/** «en octubre», or the days of a period that is not one month. */
const whenOf = ({ month, range }: Asked) =>
  month === null ? describeWhen(range) : `en ${monthLabel(month, currentMonthKey())}`;

const listSearchOf = ({ category, accountId, range }: Asked) => ({
  category,
  direction: "outgoing" as const,
  transfers: "exclude" as const,
  account: accountId,
  from: dayStringOf(range.from),
  to: dayStringOf(range.to - 1),
});

/** What its months cost on average, and over how many that is. */
function averageFor({ month, range }: Asked, months: readonly MonthFigure[]) {
  // A month over a month is held against the ones before it; a longer period
  // is made of months, so its average is of the finished ones inside it.
  const { average, averagedOver } =
    month === null
      ? averageMonth(wholeMonthsIn(months, range, currentMonthKey()))
      : categoryStats(months);
  return {
    average,
    averagedOver,
    averageLabel: `Promedio de ${averagedOver} ${averagedOver === 1 ? "mes" : "meses"}`,
  };
}

/** Four blocks, each with its own reads: one that is slow holds up no other. */
export function CategoryDetail({
  asked,
  accounts,
}: {
  asked: Asked;
  accounts: readonly Account[];
}) {
  return (
    <div className="flex flex-col gap-6">
      <Figures asked={asked} />
      <CapOf asked={asked} />
      <MonthByMonth asked={asked} />
      <div className="grid grid-cols-1 gap-4 [&>*]:min-w-0 lg:grid-cols-2">
        <WhereSpent asked={asked} />
        <LatestMovements asked={asked} accounts={accounts} />
      </div>
    </div>
  );
}

function Figures({ asked }: { asked: Asked }) {
  const trendRead = useQuery(runQuery(asked));
  const merchantsRead = useQuery(merchantsQuery(asked));
  // The same days of the month before, not all of it: the figure this is read
  // beside has only lived that long.
  const days = sameDaysBefore(asked.range);
  const beforeRead = useQuery(
    summaryQuery("month", { ...scopeOf(asked), from: days.from, to: days.to }),
  );
  // Only the days asked for: the run's months are whole ones.
  const insideRead = useQuery(
    summaryQuery("month", {
      ...scopeOf(asked),
      from: asked.range.from,
      to: asked.range.to,
    }),
  );
  const shown = useShown(
    JSON.stringify(asked),
    trendRead.data && merchantsRead.data && beforeRead.data && insideRead.data
      ? {
          asked,
          trend: trendRead.data,
          merchants: merchantsRead.data,
          earlier: beforeRead.data,
          inside: insideRead.data,
        }
      : null,
    [trendRead, merchantsRead, beforeRead, insideRead],
  );

  return (
    <Block bare shown={shown} what="las cifras" skeleton={<FiguresSkeleton />}>
      {({ asked, trend, merchants, earlier, inside }) => {
        const { label, month, range, currency } = asked;
        const thisMonth = currentMonthKey();
        const before = sameDaysBefore(range);
        const months = monthlyOutgoing(trend, currency);
        const totals = merchants.totals.find((entry) => entry.currency === currency);
        const total = totals?.outgoing ?? "0";
        const count = totals?.movements ?? 0;
        const ticket = dividedBy(total, count);
        const previous = amountIn(earlier.totals, currency);
        const { average, averagedOver, averageLabel } = averageFor(asked, months);
        const dearest = dearestMonth(monthsInside(inside, currency));
        const partial = month === thisMonth;
        const when = whenOf(asked);
        return (
          <section className="grid grid-cols-2 gap-3 [&>*]:min-w-0 lg:grid-cols-5">
            <Figure
              wide
              icon={Sigma}
              label={`${label} ${when}${partial ? ", hasta hoy" : ""}`}
              highlight
            >
              <Money amount={total} currency={currency} size="lg" />
            </Figure>

            {month === null ? (
              <Figure icon={CalendarRange} label="El mes que más costó">
                {dearest ? (
                  <>
                    <Money
                      amount={dearest.outgoing}
                      currency={currency}
                      size="sm"
                      className="text-xl"
                    />
                    <span className="text-faint text-xs first-letter:uppercase">
                      {monthLabel(dearest.key, thisMonth)}
                    </span>
                  </>
                ) : (
                  <span className="text-faint text-sm">Ninguno costó nada</span>
                )}
              </Figure>
            ) : (
              <Figure
                icon={CalendarRange}
                label={`${describeWhen(before)[0]?.toUpperCase()}${describeWhen(before).slice(1)}`}
              >
                {isZero(previous) ? (
                  <span className="text-faint text-sm">No hubo gasto</span>
                ) : (
                  <>
                    <Money
                      amount={previous}
                      currency={currency}
                      size="sm"
                      tone="neutral"
                      className="text-xl"
                    />
                    <Change
                      previous={previous}
                      current={total}
                      currency={currency}
                      lowerIsBetter
                    />
                  </>
                )}
              </Figure>
            )}

            <Figure icon={Hash} label={averagedOver > 0 ? averageLabel : "Promedio"}>
              {average === null ? (
                <span className="text-faint text-sm">
                  Aún no hay meses para comparar
                </span>
              ) : (
                <>
                  <Money
                    amount={average}
                    currency={currency}
                    size="sm"
                    tone="neutral"
                    className="text-xl"
                  />
                  {month === null ? null : (
                    <Change
                      previous={average}
                      current={total}
                      currency={currency}
                      lowerIsBetter
                    />
                  )}
                  {partial ? (
                    <span className="text-faint text-xs">
                      Son meses completos; este va en curso
                    </span>
                  ) : null}
                </>
              )}
            </Figure>

            <Figure icon={Store} label="Movimientos" fill>
              <span className="font-semibold text-xl tabular-nums">{count}</span>
              {ticket ? (
                <span className="text-faint text-xs">
                  En promedio <Money amount={ticket} currency={currency} size="sm" />{" "}
                  cada uno
                </span>
              ) : null}
            </Figure>
          </section>
        );
      }}
    </Block>
  );
}

/** Nothing until it is known there is one: most categories have none. */
function CapOf({ asked }: { asked: Asked }) {
  const { category, currency, range } = asked;
  const { data } = useQuery(budgetsQuery(monthKeyOf(range.to - 1)));
  const cap = data?.budgets.find(
    (budget) =>
      !budget.retired &&
      budget.currency === currency &&
      budget.scope.categories.includes(category),
  );
  return cap ? <CapLine cap={cap} currency={currency} /> : null;
}

function MonthByMonth({ asked }: { asked: Asked }) {
  const read = useQuery(runQuery(asked));
  const shown = useShown(
    JSON.stringify(asked),
    read.data ? { asked, trend: read.data } : null,
    [read],
  );

  return (
    <Block shown={shown} what="el mes a mes" skeleton={<CashSkeleton />}>
      {({ asked, trend }) => {
        const { category, label, currency, accountId } = asked;
        const months = monthlyOutgoing(trend, currency);
        const { average, averageLabel } = averageFor(asked, months);
        return (
          <Card lift={false} className="flex flex-col gap-3">
            <h2 className="font-medium text-sm">Mes a mes</h2>
            <Columns
              buckets={bucketsOf(trend, "month")}
              series={[
                {
                  key: "outgoing",
                  label,
                  tone: categoryTone(category),
                  points: months.map((each) => ({
                    value: toChartValue(each.outgoing),
                    amount: each.outgoing,
                  })),
                },
              ]}
              mode="grouped"
              currency={currency}
              average={
                average === null ? null : { amount: average, label: averageLabel }
              }
              caption={`${label}, mes a mes.`}
              movementsOf={(index) => {
                const bucket = trend.buckets[index];
                if (!bucket) return null;

                return {
                  category,
                  direction: "outgoing",
                  transfers: "exclude",
                  account: accountId,
                  from: dayStringOf(bucket.starts_at),
                  to: dayStringOf(bucket.ends_at - 1),
                };
              }}
            />
          </Card>
        );
      }}
    </Block>
  );
}

function WhereSpent({ asked }: { asked: Asked }) {
  const read = useQuery(merchantsQuery(asked));
  const shown = useShown(
    JSON.stringify(asked),
    read.data ? { asked, merchants: read.data } : null,
    [read],
  );

  return (
    <Block shown={shown} what="tus comercios" skeleton={<RowsSkeleton />}>
      {({ asked, merchants }) => (
        <Card lift={false} className="flex flex-col gap-3">
          <h2 className="font-medium text-sm">Dónde se gastó</h2>
          <RankedBars
            rows={merchantRows(merchants, asked)}
            currency={asked.currency}
            empty={`No hubo gastos de ${asked.label} ${whenOf(asked)}.`}
          />
        </Card>
      )}
    </Block>
  );
}

/** The merchants listed, and the rest folded into a last row. */
function merchantRows(merchants: Summary, asked: Asked): RankedRow[] {
  const { currency } = asked;
  const listSearch = listSearchOf(asked);
  const peak = Math.max(
    ...merchants.groups.map((group) => toChartValue(amountIn(group.totals, currency))),
    toChartValue(amountIn(merchants.others?.totals ?? [], currency)),
    0,
  );
  return [
    ...merchants.groups.map((group, index) => ({
      key: group.key ?? `sin-comercio-${index}`,
      label: group.key === null ? "Sin comercio" : group.label,
      amount: amountIn(group.totals, currency),
      fill: peak > 0 ? toChartValue(amountIn(group.totals, currency)) / peak : 0,
      tone: SPENDING_FILL,
      to:
        group.key === null
          ? undefined
          : {
              to: "/transacciones" as const,
              search: { ...listSearch, merchant: group.key },
            },
    })),
    ...(merchants.others
      ? [
          {
            key: "otros",
            label: `Los demás (${merchants.folded})`,
            amount: amountIn(merchants.others.totals, currency),
            fill:
              peak > 0
                ? toChartValue(amountIn(merchants.others.totals, currency)) / peak
                : 0,
            tone: REMAINDER_FILL,
          },
        ]
      : []),
  ].filter((row) => toChartValue(row.amount) > 0);
}

function LatestMovements({
  asked,
  accounts,
}: {
  asked: Asked;
  accounts: readonly Account[];
}) {
  const read = useQuery(
    transactionsQuery({
      ...scopeOf(asked),
      from: asked.range.from,
      to: asked.range.to,
      limit: LISTED,
    }),
  );
  const shown = useShown(
    JSON.stringify(asked),
    read.data ? { asked, movements: read.data } : null,
    [read],
  );

  return (
    <Block shown={shown} what="los movimientos" skeleton={<RowsSkeleton />}>
      {({ asked, movements }) => (
        <Card lift={false} className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-medium text-sm">Movimientos</h2>
            <Link
              to="/transacciones"
              search={listSearchOf(asked)}
              className="-my-2 inline-flex min-h-11 shrink-0 items-center gap-1.5 text-cyan text-xs hover:underline"
            >
              Ver en Transacciones
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </div>

          {movements.transactions.length === 0 ? (
            <p className="py-6 text-center text-muted text-sm">
              Ningún movimiento de {asked.label} {whenOf(asked)}.
            </p>
          ) : (
            <ul className="flex flex-col [&>*+*]:border-line/60 [&>*+*]:border-t">
              {movements.transactions.map((movement) => (
                <li key={movement.id}>
                  <Link
                    to="/transacciones/$transactionId"
                    params={{ transactionId: movement.id }}
                    className="flex min-h-12 items-center justify-between gap-3 py-2 transition-colors hover:text-cyan"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm">
                        {movement.merchant?.display_name ?? movement.counterparty}
                      </span>
                      <span className="block text-faint text-xs">
                        {formatDayMonth(movement.occurred_at)}
                        {movement.account_id
                          ? ` · ${accounts.find((each) => each.id === movement.account_id)?.name ?? ""}`
                          : ""}
                      </span>
                    </span>
                    <Money
                      amount={movement.amount}
                      currency={movement.currency}
                      size="sm"
                      className="shrink-0"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {movements.total > movements.transactions.length ? (
            <p className="text-faint text-xs">
              Se ven {movements.transactions.length} de {movements.total}; el resto, en
              Transacciones.
            </p>
          ) : null}
        </Card>
      )}
    </Block>
  );
}

export function FiguresSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      {["col-span-2", "", "", "col-span-2 lg:col-span-1"].map((span, index) => (
        <Card
          // biome-ignore lint/suspicious/noArrayIndexKey: four fixed placeholders
          key={index}
          lift={false}
          className={cn("flex h-36 flex-col gap-4", span)}
        >
          <div className="shimmer h-4 w-2/3 rounded bg-surface-raised" />
          <div className="shimmer h-8 w-4/5 rounded-lg bg-surface-raised" />
        </Card>
      ))}
    </div>
  );
}

function amountIn(
  totals: readonly { currency: string; outgoing: string }[],
  currency: string,
): string {
  return totals.find((entry) => entry.currency === currency)?.outgoing ?? "0";
}

function Figure({
  icon: Icon,
  label,
  highlight = false,
  wide = false,
  fill = false,
  children,
}: {
  icon: typeof Tag;
  label: string;
  highlight?: boolean;
  /** Two columns wide: the figure the screen is about. */
  wide?: boolean;
  /** Alone on its row on a phone, so it takes the whole of it. */
  fill?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Card
      lift={false}
      glow={highlight ? "accent" : "none"}
      className={cn(
        "flex flex-col gap-2 p-4 sm:p-5",
        wide && "col-span-2",
        fill && "col-span-2 lg:col-span-1",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-muted text-sm">{label}</p>
        <span
          aria-hidden
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-lg",
            highlight ? "bg-accent/12 text-accent" : "bg-surface-raised text-muted",
          )}
        >
          <Icon className="size-4" />
        </span>
      </div>
      <div className="flex min-w-0 flex-col gap-1">{children}</div>
    </Card>
  );
}

/** The cap that covers this category, as far as it has gone this month. */
function CapLine({
  cap,
  currency,
}: {
  cap: {
    name: string;
    spent: string;
    limit: string;
    state: "ok" | "warning" | "over";
  };
  currency: string;
}) {
  const share = Math.min(1, toChartValue(cap.spent) / (toChartValue(cap.limit) || 1));

  return (
    <Card lift={false} className="flex flex-col gap-2 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Link
          to="/presupuestos"
          className="flex items-center gap-2 text-sm transition-colors hover:text-cyan"
        >
          <Target className="size-4 text-cyan" aria-hidden />
          Tope «{cap.name}»
        </Link>
        <span className="text-muted text-xs">
          <Money amount={cap.spent} currency={currency} size="sm" /> de{" "}
          <Money amount={cap.limit} currency={currency} size="sm" />
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-raised">
        <div
          className={cn(
            "h-full rounded-full",
            cap.state === "over"
              ? "bg-outgoing"
              : cap.state === "warning"
                ? "bg-warn"
                : "bg-incoming",
          )}
          style={{ width: `${Math.round(share * 100)}%` }}
        />
      </div>
    </Card>
  );
}
