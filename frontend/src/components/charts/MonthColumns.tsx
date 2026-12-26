/**
 * What each month cost, split into its bills and the rest, over the line of a
 * normal one.
 *
 * The month being lived carries a dashed outline up to where it is estimated
 * to close, so a short column on the 10th is not read as a cheap month.
 */

import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { type CSSProperties, useState } from "react";
import {
  FillMark,
  Legend,
  type LegendEntry,
  LineMark,
} from "@/components/charts/Legend";
import { GUTTER, Scrub } from "@/components/charts/Scrub";
import { roundTop } from "@/components/charts/scale";
import { Money } from "@/components/Money";
import { cn } from "@/lib/cn";
import { formatMonthKey } from "@/lib/dates";
import { formatMoney, toChartValue } from "@/lib/money";
import type { Month } from "@/reports/months";

const FIXED_FILL = "bg-chart-other";

export function MonthColumns({
  months,
  normal,
  estimate,
  runningMonth,
  currency,
  tone,
  hidden,
  onHide,
  movementsOf,
}: {
  months: readonly Month[];
  /** The average of the closed ones, as the card already states it. */
  normal: string | null;
  /** Where the running month would close. */
  estimate: string | null;
  runningMonth: string;
  currency: string;
  /** The `bg-*` of the variable part. */
  tone: string;
  hidden: readonly string[];
  onHide: (hidden: string[]) => void;
  /** The filter of the movements behind a month. */
  movementsOf: (month: Month) => Record<string, unknown>;
}) {
  const [touched, setTouched] = useState<number | null>(null);
  const at =
    touched !== null && touched < months.length
      ? touched
      : Math.max(0, months.length - 1);
  // Nobody declared a bill, so there is nothing to split.
  const split = months.some((month) => toChartValue(month.fixed) > 0);
  const noFixed = split && hidden.includes("fijo");
  const noVariable = split && hidden.includes("variable");
  const whole = !noFixed && !noVariable;

  const fixedOf = (month: Month) => (noFixed ? 0 : toChartValue(month.fixed));
  const variableOf = (month: Month) => (noVariable ? 0 : toChartValue(month.variable));
  const ceiling = roundTop(
    Math.max(
      ...months.map((month) => fixedOf(month) + variableOf(month)),
      whole ? toChartValue(normal ?? "0") : 0,
      whole ? toChartValue(estimate ?? "0") : 0,
    ),
  );

  const nameOf = (key: string) => formatMonthKey(key).split(" ")[0] ?? key;
  const describe = (index: number) => {
    const month = months[index];
    if (!month) return "";
    return [
      `${formatMonthKey(month.key)}${month.key === runningMonth ? ", en curso" : ""}`,
      formatMoney(month.total, currency),
      split
        ? `en facturas ${formatMoney(month.fixed, currency)} y lo demás ${formatMoney(month.variable, currency)}`
        : null,
    ]
      .filter((part) => part !== null)
      .join(", ");
  };

  const entries: LegendEntry[] = [
    ...(split
      ? [
          { key: "fijo", label: "Facturas", mark: <FillMark tone={FIXED_FILL} /> },
          { key: "variable", label: "Lo demás", mark: <FillMark tone={tone} /> },
        ]
      : []),
    ...(normal && whole
      ? [
          {
            key: "normal",
            label: "Mes normal",
            mark: <LineMark color="var(--color-cyan)" dashed />,
            fixed: true,
          },
        ]
      : []),
    ...(estimate && whole
      ? [
          {
            key: "cierre",
            label: "Cierre estimado",
            mark: (
              <span className="block size-3 rounded-sm border border-muted border-dashed" />
            ),
            fixed: true,
          },
        ]
      : []),
  ];
  const read = months[at];

  return (
    <figure className="flex flex-col gap-2">
      <Scrub
        label="Gasto de cada mes"
        count={Math.max(1, months.length)}
        at={at}
        onMove={setTouched}
        describe={describe}
        ceiling={ceiling}
        className="h-44 sm:h-56"
      >
        <div className="pointer-events-none absolute inset-0 flex overflow-hidden">
          {months.map((month, index) => {
            const low = fixedOf(month) / ceiling;
            const high = variableOf(month) / ceiling;
            return (
              <div
                key={month.key}
                className={cn(
                  "relative flex-1 transition-opacity duration-150",
                  touched !== null && index !== at && "opacity-50",
                )}
              >
                <div className="absolute inset-y-0 left-1/2 w-3/5 max-w-10 -translate-x-1/2">
                  {estimate && whole && month.key === runningMonth ? (
                    <span
                      className="absolute inset-x-0 bottom-0 rounded-t-sm border border-muted border-b-0 border-dashed"
                      style={{ height: `${(toChartValue(estimate) / ceiling) * 100}%` }}
                    />
                  ) : null}
                  <Part tone={FIXED_FILL} from={0} size={low} />
                  <Part tone={tone} from={low} size={high} />
                </div>
              </div>
            );
          })}
          {normal && whole ? (
            <span
              className="absolute inset-x-0 border-cyan border-t border-dashed"
              style={{ bottom: `${(toChartValue(normal) / ceiling) * 100}%` }}
            />
          ) : null}
        </div>
      </Scrub>

      <div
        aria-hidden
        className={cn("flex text-center text-[11px] text-faint", GUTTER)}
      >
        {months.map((month) => (
          <span key={month.key} className="min-w-0 flex-1">
            {nameOf(month.key).slice(0, 3)}
          </span>
        ))}
      </div>

      {read ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <p aria-hidden className="flex flex-wrap items-baseline gap-x-4 text-sm">
            <span className="text-muted first-letter:uppercase">
              {nameOf(read.key)}
              {read.key === runningMonth ? ", en curso" : ""}
            </span>
            <Money amount={read.total} currency={currency} size="sm" />
            {split ? (
              <span className="text-muted">
                en facturas <Money amount={read.fixed} currency={currency} size="sm" />
              </span>
            ) : null}
          </p>
          <Link
            to="/transacciones"
            search={movementsOf(read)}
            className="press inline-flex min-h-11 items-center gap-1.5 rounded-lg text-cyan text-sm hover:underline"
          >
            Ver los movimientos de {nameOf(read.key)}
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </div>
      ) : null}

      {entries.length > 0 ? (
        <Legend entries={entries} hidden={hidden} onToggle={onHide} />
      ) : null}

      <div className="sr-only">
        <table>
          <caption>Gasto de cada mes</caption>
          <thead>
            <tr>
              <th>Mes</th>
              <th>Total</th>
              <th>Facturas</th>
              <th>Lo demás</th>
            </tr>
          </thead>
          <tbody>
            {months.map((month) => (
              <tr key={month.key}>
                <th scope="row">{formatMonthKey(month.key)}</th>
                <td>{formatMoney(month.total, currency)}</td>
                <td>{formatMoney(month.fixed, currency)}</td>
                <td>{formatMoney(month.variable, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

/** One part of a column: a full-height block moved and scaled into place. */
function Part({ tone, from, size }: { tone: string; from: number; size: number }) {
  return (
    <span
      className={cn("column-part absolute inset-0", tone)}
      style={
        { "--from": `${-from * 100}%`, "--size": size.toFixed(4) } as CSSProperties
      }
    />
  );
}
