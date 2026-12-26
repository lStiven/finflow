/**
 * The one figure of the screen, what it is measured against, and the drawing
 * that shows how it got there. The three facts under it are closed: they
 * answer the next question of whoever has one.
 */

import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import type { Allowance } from "@/api/queries";
import { Change } from "@/components/Change";
import { CountUpMoney } from "@/components/CountUpMoney";
import { Cumulative } from "@/components/charts/Cumulative";
import { MonthColumns } from "@/components/charts/MonthColumns";
import {
  categoryColor,
  categoryTone,
  SPENDING_FILL,
} from "@/components/charts/palette";
import { Money } from "@/components/Money";
import { Card } from "@/components/ui/Card";
import { FoldRow } from "@/components/ui/FoldRow";
import { currentMonthKey, formatIsoDayMonth } from "@/lib/dates";
import { differenceOf, isZero, signOf, toChartValue } from "@/lib/money";
import { breakdownOf, perDay } from "@/plan/allowance";
import { ESTIMATE_FROM_DAY, type Estimate } from "@/reports/estimate";
import { TEXT_LINK } from "@/reports/links";
import { drilldown, isWhole, monthDrilldown, type View } from "@/reports/shape";
import { type MonthsStanding, monthName, type RunStanding } from "@/reports/standing";
import type { Extra } from "@/reports/useStanding";

export function HowAmIDoing({
  view,
  standing,
  allowance,
  planning,
  bills,
  hidden,
  onHide,
}: {
  view: View;
  standing: RunStanding | MonthsStanding;
  allowance: Allowance | null;
  /** Its plan is still on its way. */
  planning: boolean;
  bills: Extra;
  hidden: readonly string[];
  onHide: (hidden: string[]) => void;
}) {
  const { currency } = view;
  const figure =
    standing.dayAmount ??
    (standing.kind === "months" ? standing.normal : null) ??
    standing.spent;

  return (
    <Card lift={false} className="flex flex-col gap-4">
      <div>
        <h2 className="font-medium text-base">{standing.title}</h2>
        <p className="mt-1">
          <CountUpMoney
            amount={figure}
            currency={currency}
            size="lg"
            className="max-[359px]:text-[2.25rem]"
          />
        </p>
        {/* Two lines on a phone whatever it says, so nothing below moves. */}
        <div className="min-h-10 text-muted text-sm sm:min-h-5">
          {standing.dayAmount !== null ? (
            <p>La gráfica sigue mostrando todo el periodo.</p>
          ) : standing.kind === "run" ? (
            <Against standing={standing} currency={currency} />
          ) : (
            <Normal standing={standing} currency={currency} />
          )}
        </div>
      </div>

      {standing.kind === "run" ? (
        <Cumulative
          lines={standing.lines}
          currency={currency}
          color={categoryColor(view.category ?? null)}
          day={view.day}
          nameNow={standing.nameNow}
          nameBefore={standing.nameBefore}
          hidden={hidden}
          onHide={onHide}
        />
      ) : (
        <MonthColumns
          months={standing.months}
          normal={standing.normal}
          estimate={standing.estimate?.total ?? null}
          runningMonth={currentMonthKey()}
          currency={currency}
          tone={view.category ? categoryTone(view.category) : SPENDING_FILL}
          hidden={hidden}
          onHide={onHide}
          movementsOf={(month) => monthDrilldown(view, month.key)}
        />
      )}

      <Facts
        view={view}
        estimate={standing.estimate}
        waiting={standing.kind === "run" ? standing.waiting : null}
        allowance={allowance}
        planning={planning}
        bills={bills}
        fixed={standing.fixed}
        spent={standing.spent}
        incoming={standing.incoming}
      />
    </Card>
  );
}

function Against({ standing, currency }: { standing: RunStanding; currency: string }) {
  if (standing.previous === null) {
    return <p>Aún no hay un periodo anterior con qué comparar.</p>;
  }
  return (
    <p>
      <Change
        previous={standing.previous}
        current={standing.spent}
        currency={currency}
        lowerIsBetter
        than={standing.than}
        size="sm"
      />
      {standing.since ? (
        <span className="block text-faint">
          Tus datos empiezan el {formatIsoDayMonth(standing.since)}.
        </span>
      ) : null}
    </p>
  );
}

function Normal({
  standing,
  currency,
}: {
  standing: MonthsStanding;
  currency: string;
}) {
  const { normal, over, running } = standing;
  if (normal === null) {
    return <p>Todavía no hay un mes cerrado para promediar.</p>;
  }
  const first = over[0];
  return (
    <p>
      {over.length === 1 && first
        ? `Lo que costó ${monthName(first.key)}, el único mes cerrado.`
        : `Promedio de ${over.length} meses cerrados.`}{" "}
      {running ? (
        <>
          <span className="capitalize">{monthName(running.key)}</span> lleva{" "}
          <Money
            amount={running.total}
            currency={currency}
            size="sm"
            className="text-sm"
          />
          .
        </>
      ) : null}
    </p>
  );
}

/* ------------------------------------------------------------------ facts */

function Facts({
  view,
  estimate,
  waiting,
  allowance,
  planning,
  bills,
  fixed,
  spent,
  incoming,
}: {
  view: View;
  estimate: Estimate | null;
  waiting: RunStanding["waiting"];
  allowance: Allowance | null;
  planning: boolean;
  bills: Extra;
  fixed: string | null;
  spent: string;
  incoming: string;
}) {
  const { currency } = view;
  const left = differenceOf(incoming, spent) ?? "0";
  // Money in is not in Restaurantes, nor in Carulla.
  const whole = isWhole(view);
  const split = fixed !== null && !isZero(fixed);
  // A single month has its own column in «Entró y salió».
  const came = whole && view.month === null;
  const coming = bills.state === "waiting" && !view.day && !view.merchantId;
  if (!(whole || estimate || split || coming || bills.state === "failed")) return null;

  return (
    <div className="-mb-3 grid grid-cols-1 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none lg:gap-x-8">
      {coming ? <FactWaiting /> : null}
      {bills.state === "failed" ? (
        <div className="flex min-h-14 flex-wrap items-center gap-x-3 border-line border-t text-muted text-sm">
          No pude traer tus facturas.
          <button type="button" onClick={bills.retry} className={TEXT_LINK}>
            Intentar de nuevo
          </button>
        </div>
      ) : null}
      {estimate ? <Closing estimate={estimate} currency={currency} /> : null}
      {waiting ? (
        <p className="flex min-h-14 items-center border-line border-t py-2 text-faint text-sm">
          {waiting === "early"
            ? `El cierre estimado aparece desde el día ${ESTIMATE_FROM_DAY} del mes.`
            : "El cierre estimado aparece cuando haya un mes completo antes de este."}
        </p>
      ) : null}
      {allowance ? <PerDay allowance={allowance} /> : planning ? <FactWaiting /> : null}
      {split ? <Split fixed={fixed} spent={spent} currency={currency} /> : null}
      {came ? (
        <Fact label="Entró" amount={incoming} currency={currency}>
          <Sum
            currency={currency}
            rows={[
              { label: "Entró", amount: incoming },
              { label: "Salió", amount: spent },
            ]}
            total={{
              label: signOf(left) < 0 ? "Faltó" : "Quedó",
              amount: left.replace(/^-/, ""),
            }}
          />
          <Link to="/transacciones" search={drilldown(view)} className={TEXT_LINK}>
            Ver lo que entró y salió
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </Fact>
      ) : null}
    </div>
  );
}

/** The row a fact is about to be, at its own height. */
function FactWaiting() {
  return (
    <div aria-hidden className="flex h-14 items-center border-line border-t">
      <div className="shimmer h-5 w-full rounded-lg bg-surface-raised" />
    </div>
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
    <Fact label="Fijo, en facturas" amount={fixed} currency={currency}>
      <div aria-hidden className="mb-3 flex h-2 gap-0.5">
        <span
          className="rounded-l-full bg-chart-other"
          style={{ flexGrow: Math.min(1, share) }}
        />
        <span
          className="rounded-r-full bg-accent"
          style={{ flexGrow: Math.max(0, 1 - share) }}
        />
      </div>
      <Sum
        currency={currency}
        rows={[
          { label: "En facturas", amount: fixed },
          { label: "Variable", amount: differenceOf(spent, fixed) ?? "0" },
        ]}
        total={{ label: "Gastado", amount: spent }}
      />
    </Fact>
  );
}

function Fact({
  label,
  amount,
  currency,
  about = "",
  children,
}: {
  label: string;
  amount: string;
  currency: string;
  /** Before the figure: «≈» on an estimate. */
  about?: string;
  children: ReactNode;
}) {
  return (
    <FoldRow
      face={
        <span className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span className="text-muted text-sm">{label}</span>
          <span className="whitespace-nowrap font-medium">
            {about}
            <Money amount={amount} currency={currency} size="sm" />
          </span>
        </span>
      }
    >
      {children}
    </FoldRow>
  );
}

/** A figure taken apart, line by line, so whoever doubts it can add it up. */
function Sum({
  rows,
  total,
  currency,
}: {
  rows: readonly { label: string; amount: string; minus?: boolean }[];
  total: { label: string; amount: string };
  currency: string;
}) {
  const line = (row: { label: string; amount: string; minus?: boolean }) => (
    <>
      <dt className="min-w-0">{row.label}</dt>
      <dd className="whitespace-nowrap tabular">
        {row.minus ? "− " : null}
        <Money amount={row.amount} currency={currency} size="sm" className="text-sm" />
      </dd>
    </>
  );
  return (
    <dl className="flex flex-col gap-1.5 text-muted text-sm">
      {rows.map((row) => (
        <div key={row.label} className="flex justify-between gap-3">
          {line(row)}
        </div>
      ))}
      <div className="flex justify-between gap-3 border-line border-t pt-1.5 text-text">
        {line(total)}
      </div>
    </dl>
  );
}

function Closing({ estimate, currency }: { estimate: Estimate; currency: string }) {
  const { daysLeft, unanswered } = estimate;
  return (
    <Fact
      label="Cierre estimado"
      about="≈ "
      amount={estimate.rounded}
      currency={currency}
    >
      <Sum
        currency={currency}
        rows={[
          { label: "Ya gastado", amount: estimate.spent },
          ...estimate.pending.map((bill) => ({
            label: `${bill.name}, el ${formatIsoDayMonth(bill.dueOn)}`,
            amount: bill.amount,
          })),
          ...(daysLeft > 0
            ? [
                {
                  label: `${daysLeft} ${daysLeft === 1 ? "día" : "días"} al ritmo de tu gasto variable`,
                  amount: estimate.rest,
                },
              ]
            : []),
        ]}
        total={{ label: "Cerraría en", amount: estimate.total }}
      />
      <p className="mt-3 text-faint text-sm leading-relaxed">
        Es un cálculo, no una promesa. Las facturas que ya pagaste no entran en el
        ritmo, para no contarlas dos veces.
      </p>
      {unanswered > 0 ? (
        <Link to="/facturas" className={TEXT_LINK}>
          {unanswered === 1
            ? "1 factura vencida sin responder"
            : `${unanswered} facturas vencidas sin responder`}
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      ) : null}
    </Fact>
  );
}

function PerDay({ allowance }: { allowance: Allowance }) {
  const daily = perDay(allowance);
  const over = signOf(allowance.available) < 0;
  return (
    <Fact
      label={over ? "Te pasaste de tu plan" : "Te queda por día"}
      amount={over ? allowance.available.replace(/^-/, "") : (daily ?? "0")}
      currency={allowance.currency}
    >
      <Sum
        currency={allowance.currency}
        rows={breakdownOf(allowance).map((row) => ({
          label: row.label,
          amount: row.amount,
          minus: row.subtracted,
        }))}
        total={{
          label: over ? "Te pasaste" : "Disponible",
          amount: allowance.available.replace(/^-/, ""),
        }}
      />
      {over ? null : (
        <p className="mt-3 text-faint text-sm">
          Repartido en {allowance.days_left}{" "}
          {allowance.days_left === 1 ? "día" : "días"}, hasta el{" "}
          {formatIsoDayMonth(allowance.until)}.
        </p>
      )}
    </Fact>
  );
}
