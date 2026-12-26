/**
 * «En qué se fue»: the same spending, by category, by merchant or by day.
 *
 * One list in place of the four blocks that repeated it. Tapping a row
 * filters the whole screen by it, so what is read here is never about
 * something else than the figure above.
 */

import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { type CSSProperties, useState } from "react";
import { type Summary, transactionsQuery } from "@/api/queries";
import { DayColumns } from "@/components/charts/DayColumns";
import { categoryTone, SPENDING_FILL } from "@/components/charts/palette";
import { RankedBars } from "@/components/charts/RankedBars";
import { Money } from "@/components/Money";
import { Card } from "@/components/ui/Card";
import { FoldRow } from "@/components/ui/FoldRow";
import { Tabs } from "@/components/ui/Tabs";
import { dayStringOf } from "@/lib/dates";
import { differenceOf, isZero, toChartValue } from "@/lib/money";
import { reportingNow } from "@/lib/periods";
import { type Day, isoDaysBetween } from "@/reports/days";
import { type Column, dayColumns, weekdayColumns } from "@/reports/explorer";
import { TEXT_LINK } from "@/reports/HowAmIDoing";
import { spendingFor } from "@/reports/reads";
import { drilldown, focusOf, rankedRows, type View } from "@/reports/shape";
import type { Grouping, ReportSearch } from "@/reports/view";
import { dropOf, pickOf } from "@/reports/view";
import { Movements, MovementsError, MovementsWaiting } from "@/reports/WhatChanged";

/** Six is where a ranked list stops being scannable. */
const FIRST = 6;
const BIGGEST = 5;

const GROUPINGS: { value: Grouping | "categoria"; label: string }[] = [
  { value: "categoria", label: "Categoría" },
  { value: "comercio", label: "Comercio" },
  { value: "dia", label: "Día" },
];

export function Explorer({
  view,
  grouping,
  onChange,
  categories,
  merchants,
  days,
  spent,
  fixed,
  nameOf,
}: {
  view: View;
  grouping: Grouping | undefined;
  onChange: (change: Partial<ReportSearch>) => void;
  categories: Summary;
  merchants: Summary;
  /** The days of the period, whatever day is picked. */
  days: readonly Day[];
  spent: string;
  /** In bills; null when that cannot be said. */
  fixed: string | null;
  nameOf: (category: string | null) => string;
}) {
  const { currency } = view;
  const tone = view.category ? categoryTone(view.category) : SPENDING_FILL;

  return (
    <Card lift={false} className="flex flex-col gap-4 pb-2">
      <h2 className="font-medium text-base">En qué se fue</h2>
      {fixed !== null && !isZero(fixed) ? (
        <Split fixed={fixed} spent={spent} currency={currency} />
      ) : null}
      <Tabs
        label="Agrupar por"
        value={grouping ?? "categoria"}
        options={GROUPINGS}
        onChange={(por) => onChange({ por: por === "categoria" ? undefined : por })}
      />
      {grouping === undefined ? (
        <RankedBars
          first={FIRST}
          rows={rankedRows(categories, {
            currency,
            tone: categoryTone,
            label: (group) => nameOf(group.key),
            onPick: ({ key }) =>
              key === null || view.category
                ? undefined
                : () => onChange(pickOf("categoria", key)),
          })}
          currency={currency}
          empty="No hay gastos aquí."
        />
      ) : grouping === "comercio" ? (
        <RankedBars
          first={FIRST}
          rows={rankedRows(merchants, {
            currency,
            tone: (key) => (key === null ? categoryTone(null) : tone),
            label: (group) => (group.key === null ? "Sin comercio" : group.label),
            onPick: ({ key }) =>
              key === null || view.merchantId
                ? undefined
                : () => onChange(pickOf("comercio", key)),
          })}
          currency={currency}
          empty="No hay gastos aquí."
        />
      ) : (
        <ByDay view={view} days={days} tone={tone} onChange={onChange} />
      )}
      <Biggest view={view} />
    </Card>
  );
}

/** What comes whatever one does, and what was decided along the way. */
function Split({
  fixed,
  spent,
  currency,
}: {
  fixed: string;
  spent: string;
  currency: string;
}) {
  const share = toChartValue(fixed) / (toChartValue(spent) || 1);
  return (
    <div>
      <div className="h-2 overflow-hidden rounded-full bg-surface-raised">
        <div
          className="share-bar h-full rounded-full bg-chart-other"
          style={{ "--share": Math.min(1, share).toFixed(4) } as CSSProperties}
        />
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 text-muted text-sm">
        <span>
          Fijo, en facturas{" "}
          <Money amount={fixed} currency={currency} size="sm" className="text-sm" />
        </span>
        <span>
          Variable{" "}
          <Money
            amount={differenceOf(spent, fixed) ?? "0"}
            currency={currency}
            size="sm"
            className="text-sm"
          />
        </span>
      </p>
    </div>
  );
}

function ByDay({
  view,
  days,
  tone,
  onChange,
}: {
  view: View;
  days: readonly Day[];
  tone: string;
  onChange: (change: Partial<ReportSearch>) => void;
}) {
  // Over several months the days do not fit side by side; the week does.
  const dated = view.mode === "run";
  const [weekly, setWeekly] = useState(false);
  const { range, currency, day } = view;
  const from = dayStringOf(range.from);
  const until = dayStringOf(Math.min(range.to, reportingNow()) - 1);

  if (!dated || weekly) {
    return (
      <div>
        <DayColumns
          key="week"
          label="Gasto por día de la semana"
          columns={weekdayColumns(days)}
          currency={currency}
          tone={tone}
        />
        {dated ? (
          <button type="button" onClick={() => setWeekly(false)} className={TEXT_LINK}>
            Ver por fecha
          </button>
        ) : null}
      </div>
    );
  }

  const actions = (column: Column) =>
    column.key === day ? (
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
    );

  return (
    <div>
      <DayColumns
        // Read again from its own day once the filter changes.
        key={day ?? "dates"}
        label="Gasto por día"
        columns={dayColumns(days, from, isoDaysBetween(from, until))}
        picked={day}
        currency={currency}
        tone={tone}
        actions={actions}
      />
      <button type="button" onClick={() => setWeekly(true)} className={TEXT_LINK}>
        Ver por día de la semana
      </button>
    </div>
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
