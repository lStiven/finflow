/**
 * «Qué cambió»: one sentence per difference that is worth one.
 *
 * Each opens the movements behind it, asked for only then, and offers the one
 * thing that can be done about it: naming what has no name, declaring what
 * comes every month, or putting a cap.
 */

import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { type CSSProperties, useState } from "react";
import {
  budgetsQuery,
  recurringQuery,
  type SummaryGroup,
  type Transaction,
  type TransactionFilters,
  transactionsQuery,
  type UncappedCategory,
} from "@/api/queries";
import { BudgetSheet, type Editing } from "@/budgets/BudgetSheet";
import { categoryTone } from "@/components/charts/palette";
import { Money } from "@/components/Money";
import { buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { FoldRow } from "@/components/ui/FoldRow";
import { Said } from "@/components/ui/Said";
import { cn } from "@/lib/cn";
import { currentMonthKey, formatDayMonth } from "@/lib/dates";
import { isZero, toChartValue } from "@/lib/money";
import { describeWhen, type Range } from "@/lib/periods";
import { UNCATEGORIZED } from "@/merchants/categories";
import { nounFor, type Shift, whatChanged } from "@/reports/changes";
import { TEXT_LINK } from "@/reports/links";
import { nextStep, unplaced } from "@/reports/nextStep";
import { spendingFor } from "@/reports/reads";
import type { View } from "@/reports/shape";
import {
  type CategorySearch,
  categorySearch,
  pickOf,
  type ReportSearch,
} from "@/reports/view";

const SHOWN = 4;
/** Enough of the largest to find four with no merchant, which no filter asks for. */
const SEARCHED = 100;

export function WhatChanged({
  title,
  view,
  search,
  now,
  beforeOf,
  current,
  earlier,
  stretches,
  reference,
  unplacedIn = current,
  spent,
  nameOf,
  onChange,
}: {
  title: string;
  view: View;
  search: ReportSearch;
  now: Range;
  /** The window shown when something stopped altogether. */
  beforeOf: (key: string | null) => Range | null;
  current: readonly SummaryGroup[];
  earlier: readonly SummaryGroup[];
  /** How many stretches `earlier` holds. None is nothing to compare with. */
  stretches: number;
  /** «que en noviembre», after an amount. */
  reference: string;
  /** The groups of the period on screen, when it is not `current`. */
  unplacedIn?: readonly SummaryGroup[];
  /** Everything spent in the period, which is what a share is a share of. */
  spent: string;
  nameOf: (category: string | null) => string;
  onChange: (change: Partial<ReportSearch>) => void;
}) {
  const { currency } = view;
  const [capping, setCapping] = useState<Editing>({
    budget: null,
    preset: null,
    id: 0,
  });
  const [capOpen, setCapOpen] = useState(false);
  const [capped, setCapped] = useState(0);
  const shifts = whatChanged({
    current,
    earlier,
    stretches,
    currency,
    nounOf: (key) => nounFor(view.category ?? key),
  });
  // Every bar on one scale, from the middle: that is what makes them a chart.
  const widest = Math.max(0, ...shifts.map((shift) => toChartValue(shift.amount)));
  const nameless = view.category ? null : unplaced(unplacedIn, currency, spent);

  return (
    <Card
      lift={false}
      // As tall as the card beside it, unless that is mostly emptiness.
      className={cn("pb-2", shifts.length > 2 && "h-full")}
    >
      <h2 className="mb-3 font-medium text-base">{title}</h2>
      {capped > 0 ? (
        <div className="mb-3">
          <Said key={capped} title="Tope puesto">
            Lo ves en Presupuestos.
          </Said>
        </div>
      ) : null}

      {shifts.length > 0 ? (
        shifts.map((shift) => (
          <Sentence
            key={shift.key ?? "none"}
            shift={shift}
            name={view.category ? shift.label : nameOf(shift.key)}
            share={toChartValue(shift.amount) / (widest || 1)}
            reference={reference}
            view={view}
            now={now}
            before={beforeOf(shift.key)}
            report={
              shift.key === null || view.category
                ? undefined
                : categorySearch(search, shift.key)
            }
            onOnly={
              view.category && shift.key !== null
                ? () => onChange(pickOf("comercio", shift.key ?? ""))
                : undefined
            }
            onCap={(preset) => {
              setCapping(({ id }) => ({ budget: null, preset, id: id + 1 }));
              setCapOpen(true);
            }}
          />
        ))
      ) : (
        <p className="pb-3 text-muted text-sm">
          {stretches === 0
            ? "Cuando haya un mes completo antes, aquí verás qué subió y qué bajó."
            : "Nada importante: tu gasto se parece al de antes."}
        </p>
      )}

      {nameless ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 border-line border-t py-2">
          <p className="min-w-0 text-muted text-sm">
            <Money
              amount={nameless}
              currency={currency}
              size="sm"
              className="text-sm"
            />{" "}
            están sin comercio o sin categoría.
          </p>
          <Classify />
        </div>
      ) : null}

      <BudgetSheet
        open={capOpen}
        editing={capping}
        month={currentMonthKey()}
        onClose={() => setCapOpen(false)}
        onSaved={() => {
          setCapOpen(false);
          setCapped(capping.id);
        }}
      />
    </Card>
  );
}

function Classify() {
  return (
    <Link to="/comercios" search={{ review: true }} className={TEXT_LINK}>
      Clasificar
      <ArrowRight className="size-3.5" aria-hidden />
    </Link>
  );
}

/** How much more or less, to either side of what it was. */
function Sway({ share, more }: { share: number; more: boolean }) {
  const bar = (
    <span
      className={cn("sway block h-full", more ? "sway-more" : "sway-less")}
      style={{ "--share": Math.max(share, 0.02).toFixed(4) } as CSSProperties}
    />
  );
  return (
    <span aria-hidden className="mt-2 flex h-2 items-stretch">
      <span className="flex-1 overflow-hidden rounded-l-full bg-surface-raised">
        {more ? null : bar}
      </span>
      <span className="-my-0.5 w-0.5 shrink-0 bg-faint" />
      <span className="flex-1 overflow-hidden rounded-r-full bg-surface-raised">
        {more ? bar : null}
      </span>
    </span>
  );
}

function Sentence({
  shift,
  name,
  share,
  reference,
  view,
  now,
  before,
  report,
  onOnly,
  onCap,
}: {
  shift: Shift;
  name: string;
  /** Of the largest change listed, 0 to 1. */
  share: number;
  reference: string;
  view: View;
  now: Range;
  before: Range | null;
  report: CategorySearch | undefined;
  /** Filters the screen by this merchant. */
  onOnly?: () => void;
  onCap: (preset: UncappedCategory) => void;
}) {
  const [asked, setAsked] = useState(false);

  return (
    <FoldRow
      onOpen={() => setAsked(true)}
      face={
        <span className="flex items-baseline gap-3">
          <span
            aria-hidden
            className={cn(
              "size-2.5 shrink-0 rounded-sm",
              categoryTone(view.category ?? shift.key),
            )}
          />
          <span className="min-w-0 flex-1 text-muted text-sm leading-relaxed">
            <strong className="font-medium text-text">{name}:</strong>{" "}
            <Money
              amount={shift.amount}
              currency={view.currency}
              size="sm"
              className="text-sm"
            />{" "}
            {shift.sign > 0 ? "más" : "menos"} {reference}, {shift.reason}.
            <Sway share={share} more={shift.sign > 0} />
          </span>
        </span>
      }
    >
      <Evidence
        asked={asked}
        shift={shift}
        view={view}
        // Nothing this time: what there is to show is what there was.
        window={isZero(shift.current) && before ? before : now}
        gone={isZero(shift.current)}
        report={report}
        onOnly={onOnly}
        onCap={onCap}
      />
    </FoldRow>
  );
}

function Evidence({
  asked,
  shift,
  view,
  window,
  gone,
  report,
  onOnly,
  onCap,
}: {
  asked: boolean;
  shift: Shift;
  view: View;
  window: Range;
  gone: boolean;
  report: CategorySearch | undefined;
  /** Filters the screen by this merchant. */
  onOnly?: () => void;
  onCap: (preset: UncappedCategory) => void;
}) {
  const filters: TransactionFilters = {
    ...spendingFor(view, window),
    ...(shift.key === null
      ? {}
      : view.category
        ? { merchant_id: shift.key }
        : { category: shift.key }),
    sort: "amount",
    limit: shift.key === null ? SEARCHED : SHOWN,
  };
  const movements = useQuery({ ...transactionsQuery(filters), enabled: asked });
  // Neither is worth an error: without them the step offered is the plain one.
  const recurring = useQuery({ ...recurringQuery, enabled: asked, retry: false });
  const budgets = useQuery({ ...budgetsQuery(), enabled: asked, retry: false });

  if (movements.isError) {
    return <MovementsError onRetry={() => void movements.refetch()} />;
  }
  if (movements.isPending || recurring.isLoading || budgets.isLoading) {
    return <MovementsWaiting />;
  }

  const found = movements.data.transactions
    .filter((movement) => shift.key !== null || movement.merchant === null)
    .slice(0, SHOWN);
  const step = nextStep({
    shift,
    category: view.category ?? shift.key,
    series: recurring.data?.series ?? [],
    budgets: budgets.data?.budgets ?? [],
    currency: view.currency,
  });

  return (
    <div className="flex flex-col gap-2">
      {gone ? (
        <p className="text-faint text-sm">Lo que hubo {describeWhen(window)}:</p>
      ) : null}
      <Movements movements={found} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
        {step.kind === "classify" ? (
          <Link
            to="/comercios"
            search={{ review: true }}
            className={cn(buttonClass("ghost"), "min-h-11 py-2")}
          >
            Clasificar
          </Link>
        ) : null}
        {step.kind === "declare" ? (
          <Link
            to="/facturas"
            search={{ vista: "facturas" }}
            className={cn(buttonClass("ghost"), "min-h-11 py-2")}
          >
            Declarar «{step.name}» como factura
          </Link>
        ) : null}
        {step.kind === "cap" ? (
          <button
            type="button"
            onClick={() => onCap(step.preset)}
            className={cn(buttonClass("ghost"), "min-h-11 py-2")}
          >
            Poner un tope
          </button>
        ) : null}
        {step.kind === "capped" ? (
          <Link
            to="/presupuestos"
            className={cn(buttonClass("ghost"), "min-h-11 py-2")}
          >
            Ver tu tope «{step.name}»
          </Link>
        ) : null}
        {onOnly && !gone ? (
          <button type="button" onClick={onOnly} className={TEXT_LINK}>
            Ver solo {shift.label}
          </button>
        ) : null}
        {report && shift.key !== UNCATEGORIZED ? (
          <Link to="/reportes/categoria" search={report} className={TEXT_LINK}>
            Ver su reporte
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        ) : null}
      </div>
    </div>
  );
}

export function MovementsError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 text-muted text-sm">
      No pude traer los movimientos.
      <button type="button" onClick={onRetry} className={TEXT_LINK}>
        Intentar de nuevo
      </button>
    </div>
  );
}

export function MovementsWaiting() {
  return (
    <div role="status" className="flex flex-col gap-2">
      <span className="sr-only">Buscando los movimientos</span>
      {[0, 1, 2].map((row) => (
        <div
          key={row}
          aria-hidden
          className="shimmer h-9 rounded-lg bg-surface-raised"
        />
      ))}
    </div>
  );
}

export function Movements({ movements }: { movements: readonly Transaction[] }) {
  return (
    <ul className="-mx-2 flex flex-col">
      {movements.map((movement) => (
        <li key={movement.id}>
          <Link
            to="/transacciones/$transactionId"
            params={{ transactionId: movement.id }}
            className="press press-wide flex min-h-11 items-center gap-3 rounded-xl px-2 text-sm hover:bg-surface-raised"
          >
            <span className="min-w-0 flex-1 truncate">
              {movement.merchant?.display_name ?? movement.counterparty}
            </span>
            <span className="shrink-0 text-faint text-xs">
              {formatDayMonth(movement.occurred_at)}
            </span>
            <Money amount={movement.amount} currency={movement.currency} size="sm" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
