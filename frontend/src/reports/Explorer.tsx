/**
 * «En qué se fue»: the same spending, by category, by merchant or by day.
 *
 * Each has the drawing its question asks for: the parts of a whole, a ranking,
 * a calendar. Tapping any of them filters the whole screen by it.
 */

import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useRef, useState } from "react";
import { transactionsQuery } from "@/api/queries";
import { DayCalendar } from "@/components/charts/DayCalendar";
import { DayColumns } from "@/components/charts/DayColumns";
import {
  categoryColor,
  categoryTone,
  SPENDING_FILL,
} from "@/components/charts/palette";
import { RankedBars } from "@/components/charts/RankedBars";
import { Ring } from "@/components/charts/Ring";
import { Money } from "@/components/Money";
import { Block } from "@/components/ui/Block";
import { Card } from "@/components/ui/Card";
import { FoldRow } from "@/components/ui/FoldRow";
import { Tabs } from "@/components/ui/Tabs";
import { cn } from "@/lib/cn";
import { dayStringOf } from "@/lib/dates";
import { holdStill } from "@/lib/holdStill";
import { isZero, sumOf, toChartValue } from "@/lib/money";
import { reportingNow } from "@/lib/periods";
import { useShown } from "@/lib/shown";
import { daysInMonth, daysOf, isoDaysBetween } from "@/reports/days";
import {
  calendarCells,
  ringSlices,
  type Slice,
  weekdayColumns,
} from "@/reports/explorer";
import { TEXT_LINK } from "@/reports/links";
import { readsFor, spendingFor } from "@/reports/reads";
import { CalendarSkeleton, RingSkeleton, RowsSkeleton } from "@/reports/Skeletons";
import { drilldown, focusOf, rankedRows, type View } from "@/reports/shape";
import { within } from "@/reports/standing";
import type { Grouping, ReportSearch } from "@/reports/view";
import { dropOf, pickOf } from "@/reports/view";
import { Movements, MovementsError, MovementsWaiting } from "@/reports/WhatChanged";

/** Six is where a ranked list stops being scannable. */
const FIRST = 6;
const BIGGEST = 5;
/** Six weeks of a calendar; more is a wall of squares. */
const MOST_CELLS = 42;

const GROUPINGS: { value: Grouping | "categoria"; label: string }[] = [
  { value: "categoria", label: "Categoría" },
  { value: "comercio", label: "Comercio" },
  { value: "dia", label: "Día" },
];

export function Explorer({
  view,
  about,
  grouping,
  onChange,
  nameOf,
  className,
}: {
  view: View;
  /** «Restaurantes», when the screen is filtered by something with a name. */
  about: string | undefined;
  grouping: Grouping | undefined;
  onChange: (change: Partial<ReportSearch>) => void;
  nameOf: (category: string | null) => string;
  className?: string;
}) {
  const card = useRef<HTMLDivElement>(null);
  // What is above the list changes height with the filter; the list stays put.
  const change = (patch: Partial<ReportSearch>) => {
    holdStill(card.current);
    onChange(patch);
  };
  const shared = { view, onChange: change };

  return (
    <div ref={card} className={cn("min-w-0", className)}>
      <Card lift={false} className="flex flex-col gap-4 pb-2">
        <h2 className="font-medium text-base">
          En qué se fue{about ? `, en ${about}` : ""}
        </h2>
        <Tabs
          label="Agrupar por"
          value={grouping ?? "categoria"}
          options={GROUPINGS}
          onChange={(por) => change({ por: por === "categoria" ? undefined : por })}
        />
        {grouping === undefined ? (
          <ByCategory {...shared} nameOf={nameOf} />
        ) : grouping === "comercio" ? (
          <ByMerchant {...shared} />
        ) : (
          <ByDay {...shared} />
        )}
        <Biggest view={view} />
      </Card>
    </div>
  );
}

type PanelProps = {
  view: View;
  onChange: (change: Partial<ReportSearch>) => void;
};

function ByCategory({
  view,
  onChange,
  nameOf,
}: PanelProps & { nameOf: (category: string | null) => string }) {
  const read = useQuery(readsFor(view).categories);
  const shown = useShown(
    JSON.stringify(view),
    read.data ? { view, summary: read.data } : null,
    [read],
  );
  const [pointed, setPointed] = useState<string | null>(null);

  return (
    <Block bare shown={shown} what="tus categorías" skeleton={<RingSkeleton />}>
      {({ view, summary }) => {
        const rows = rankedRows(summary, {
          currency: view.currency,
          tone: categoryTone,
          label: (group) => nameOf(group.key),
          onPick: ({ key }) =>
            key === null || view.category
              ? undefined
              : () => onChange(pickOf("categoria", key)),
        });
        const slices = ringSlices(rows, FIRST);
        return (
          <div className="flex flex-col items-center gap-x-10 gap-y-5 sm:flex-row">
            {slices.length > 0 ? (
              <Ring
                slices={slices}
                pointed={pointed}
                onPoint={setPointed}
                onPick={(key) => rows.find((row) => row.key === key)?.onPick?.()}
              >
                <Middle slices={slices} pointed={pointed} currency={view.currency} />
              </Ring>
            ) : null}
            <div className="w-full min-w-0 flex-1">
              <RankedBars
                first={FIRST}
                rows={rows}
                currency={view.currency}
                empty="No hay gastos aquí."
                pointed={pointed}
                onPoint={setPointed}
              />
            </div>
          </div>
        );
      }}
    </Block>
  );
}

/** The whole, or the slice somebody is pointing at. */
function Middle({
  slices,
  pointed,
  currency,
}: {
  slices: readonly Slice[];
  pointed: string | null;
  currency: string;
}) {
  const slice = slices.find((each) => each.key === pointed);
  const total = sumOf(slices.map((each) => each.amount)) ?? "0";
  const share = slice ? toChartValue(slice.amount) / (toChartValue(total) || 1) : null;
  return (
    <>
      <span className="truncate text-muted text-xs">{slice?.label ?? "Total"}</span>
      <Money amount={slice?.amount ?? total} currency={currency} size="sm" />
      <span className="h-4 text-faint text-xs tabular">
        {share === null ? "" : share < 0.01 ? "<1%" : `${Math.round(share * 100)}%`}
      </span>
    </>
  );
}

function ByMerchant({ view, onChange }: PanelProps) {
  const read = useQuery(readsFor(view).merchants);
  const shown = useShown(
    JSON.stringify(view),
    read.data ? { view, summary: read.data } : null,
    [read],
  );

  return (
    <Block bare shown={shown} what="tus comercios" skeleton={<RowsSkeleton />}>
      {({ view, summary }) => (
        <RankedBars
          first={FIRST}
          rows={rankedRows(summary, {
            currency: view.currency,
            tone: (key) => (key === null ? categoryTone(null) : toneOf(view)),
            label: (group) => (group.key === null ? "Sin comercio" : group.label),
            onPick: ({ key }) =>
              key === null || view.merchantId
                ? undefined
                : () => onChange(pickOf("comercio", key)),
          })}
          currency={view.currency}
          empty="No hay gastos aquí."
        />
      )}
    </Block>
  );
}

const toneOf = (view: View) =>
  view.category ? categoryTone(view.category) : SPENDING_FILL;

function ByDay({ view, onChange }: PanelProps) {
  const read = useQuery(readsFor(view).days);
  const shown = useShown(
    JSON.stringify(view),
    read.data ? { view, summary: read.data } : null,
    [read],
  );

  return (
    <Block bare shown={shown} what="tus días" skeleton={<CalendarSkeleton />}>
      {({ view, summary }) => {
        const days = within(daysOf(summary, view.currency), view.range);
        const week = (
          <DayColumns
            label="Gasto por día de la semana"
            columns={weekdayColumns(days)}
            currency={view.currency}
            tone={toneOf(view)}
            // As tall as the calendar beside it.
            className="h-36 lg:h-64"
          />
        );
        const from = dayStringOf(view.range.from);
        const today = dayStringOf(Math.min(view.range.to, reportingNow()) - 1);
        const count = view.month
          ? daysInMonth(view.month)
          : isoDaysBetween(from, today);
        // Over several months a day is a speck; the week still says something.
        if (view.mode === "months" || count > MOST_CELLS) return week;

        return (
          <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
            <DayCalendar
              // Read again from its own day once the filter changes.
              key={view.day ?? "dates"}
              label="Gasto por día"
              {...calendarCells(days, { from, count, today })}
              picked={view.day}
              currency={view.currency}
              color={categoryColor(view.category ?? null)}
              actions={(column) =>
                column.key === view.day ? (
                  <button
                    type="button"
                    onClick={() => onChange(dropOf("dia"))}
                    className={TEXT_LINK}
                  >
                    Quitar este día
                  </button>
                ) : isZero(column.amount) ? null : (
                  <button
                    type="button"
                    onClick={() => onChange({ dia: column.key })}
                    className={TEXT_LINK}
                  >
                    Ver solo este día
                  </button>
                )
              }
            />
            {week}
          </div>
        );
      }}
    </Block>
  );
}

function Biggest({ view }: { view: View }) {
  const [asked, setAsked] = useState(false);
  const movements = useQuery({
    ...transactionsQuery({
      ...spendingFor(view, focusOf(view)),
      sort: "amount",
      limit: BIGGEST,
    }),
    enabled: asked,
  });

  return (
    <FoldRow
      onOpen={() => setAsked(true)}
      face={<span className="text-muted text-sm">Los movimientos más grandes</span>}
    >
      {movements.isError ? (
        <MovementsError onRetry={() => void movements.refetch()} />
      ) : movements.data ? (
        <Movements movements={movements.data.transactions} />
      ) : (
        <MovementsWaiting />
      )}
      <Link
        to="/transacciones"
        search={drilldown(view, { direction: "outgoing" })}
        className={TEXT_LINK}
      >
        Ver todos en Transacciones
        <ArrowRight className="size-3.5" aria-hidden />
      </Link>
    </FoldRow>
  );
}
