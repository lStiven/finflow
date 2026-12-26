/**
 * What came in beside what went out, month by month.
 *
 * Two columns on one axis, so the taller one answers on sight. With a filter
 * on there is one: nobody is paid in Restaurantes.
 */

import { type CSSProperties, type ReactNode, useState } from "react";
import { FillMark, Legend } from "@/components/charts/Legend";
import { GUTTER, Scrub } from "@/components/charts/Scrub";
import { roundTop } from "@/components/charts/scale";
import { Money } from "@/components/Money";
import { cn } from "@/lib/cn";
import { formatMonthKey } from "@/lib/dates";
import { formatMoney, signOf, toChartValue } from "@/lib/money";
import type { CashMonth } from "@/reports/cashflow";

const IN_FILL = "bg-chart-in";

export function CashColumns({
  label,
  months,
  both,
  runningMonth,
  currency,
  tone,
  actions,
}: {
  label: string;
  months: readonly CashMonth[];
  /** Both directions, or only what went out. */
  both: boolean;
  runningMonth: string;
  currency: string;
  /** The `bg-*` of what went out. */
  tone: string;
  /** What can be done with the month being read. */
  actions: (month: CashMonth) => ReactNode;
}) {
  const [touched, setTouched] = useState<number | null>(null);
  const at =
    touched !== null && touched < months.length
      ? touched
      : Math.max(0, months.length - 1);
  const series = (month: CashMonth) =>
    both
      ? [
          { key: "in", amount: month.incoming, tone: IN_FILL },
          { key: "out", amount: month.outgoing, tone },
        ]
      : [{ key: "out", amount: month.outgoing, tone }];
  const ceiling = roundTop(
    Math.max(0, ...months.flatMap(series).map(({ amount }) => toChartValue(amount))),
  );
  const nameOf = (key: string) => formatMonthKey(key).split(" ")[0] ?? key;
  const leftOf = (month: CashMonth) => ({
    word: signOf(month.left) < 0 ? "Faltó" : "Quedó",
    amount: month.left.replace(/^-/, ""),
  });
  const describe = (index: number) => {
    const month = months[index];
    if (!month) return "";
    const name = `${formatMonthKey(month.key)}${month.key === runningMonth ? ", en curso" : ""}`;
    if (!both) return `${name}, ${formatMoney(month.outgoing, currency)}`;
    const { word, amount } = leftOf(month);
    return `${name}, entró ${formatMoney(month.incoming, currency)}, salió ${formatMoney(month.outgoing, currency)}, ${word.toLowerCase()} ${formatMoney(amount, currency)}`;
  };
  const read = months[at];

  return (
    <figure className="flex flex-col gap-2">
      <Scrub
        label={label}
        count={Math.max(1, months.length)}
        at={at}
        // The link under it is about the month read, so leaving keeps it.
        onMove={(index) => {
          if (index !== null) setTouched(index);
        }}
        describe={describe}
        ceiling={ceiling}
        className="h-44"
      >
        <div className="pointer-events-none absolute inset-0 flex overflow-hidden">
          {months.map((month, index) => (
            <div
              key={month.key}
              className={cn(
                "flex flex-1 justify-center gap-0.5 transition-opacity duration-150",
                index !== at && "opacity-55",
              )}
            >
              {series(month).map((part) => (
                <span
                  key={part.key}
                  className={cn(
                    "relative h-full overflow-hidden",
                    both ? "w-[30%] max-w-6" : "w-1/2 max-w-10",
                  )}
                >
                  <span
                    className={cn("column-part absolute inset-0", part.tone)}
                    style={
                      {
                        "--size": (toChartValue(part.amount) / ceiling).toFixed(4),
                      } as CSSProperties
                    }
                  />
                </span>
              ))}
            </div>
          ))}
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

      {both ? (
        <Legend
          entries={[
            {
              key: "in",
              label: "Entró",
              mark: <FillMark tone={IN_FILL} />,
              fixed: true,
            },
            { key: "out", label: "Salió", mark: <FillMark tone={tone} />, fixed: true },
          ]}
          onToggle={() => undefined}
        />
      ) : null}

      {read ? (
        <div>
          <p className="text-muted text-sm first-letter:uppercase">
            {nameOf(read.key)}
            {read.key === runningMonth ? ", en curso" : ""}
          </p>
          <dl className="mt-1 grid grid-cols-[repeat(auto-fit,minmax(5.25rem,1fr))] gap-x-2 gap-y-1">
            {(both
              ? [
                  { word: "Entró", amount: read.incoming },
                  { word: "Salió", amount: read.outgoing },
                  leftOf(read),
                ]
              : [{ word: "Salió", amount: read.outgoing }]
            ).map(({ word, amount }) => (
              <div key={word}>
                <dt className="text-faint text-xs">{word}</dt>
                <dd>
                  <Money
                    amount={amount}
                    currency={currency}
                    size="sm"
                    className="max-sm:text-sm"
                  />
                </dd>
              </div>
            ))}
          </dl>
          {actions(read)}
        </div>
      ) : null}

      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th>Mes</th>
              {both ? <th>Entró</th> : null}
              <th>Salió</th>
            </tr>
          </thead>
          <tbody>
            {months.map((month) => (
              <tr key={month.key}>
                <th scope="row">{formatMonthKey(month.key)}</th>
                {both ? <td>{formatMoney(month.incoming, currency)}</td> : null}
                <td>{formatMoney(month.outgoing, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
