import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { CashColumns } from "@/components/charts/CashColumns";
import { categoryTone, SPENDING_FILL } from "@/components/charts/palette";
import { Block } from "@/components/ui/Block";
import { Card } from "@/components/ui/Card";
import { currentMonthKey, monthRange } from "@/lib/dates";
import { useShown } from "@/lib/shown";
import { cashMonths, cashWindow } from "@/reports/cashflow";
import { TEXT_LINK } from "@/reports/links";
import { cashRead } from "@/reports/reads";
import { CashSkeleton } from "@/reports/Skeletons";
import { drilldown, type View } from "@/reports/shape";
import { monthName } from "@/reports/standing";

/**
 * «Entró y salió», over the last few months. Filtered, it is how much that
 * category or merchant took from each one.
 */
export function CashCard({
  view,
  about,
  className,
}: {
  view: View;
  /** «Restaurantes», when the screen is filtered by something with a name. */
  about: string | undefined;
  className?: string;
}) {
  const read = useQuery(cashRead(view));
  const shown = useShown(
    JSON.stringify([view, about]),
    read.data ? { view, about, summary: read.data } : null,
    [read],
  );

  return (
    <Block
      shown={shown}
      what="lo que entró y salió"
      skeleton={<CashSkeleton />}
      className={className}
    >
      {({ view, about, summary }) => {
        const both = view.category === undefined && view.merchantId === undefined;
        const title = both ? "Entró y salió" : `${about ?? "Este filtro"}, mes a mes`;
        const window = cashWindow(view.range);
        const months = cashMonths(summary, { window, currency: view.currency });

        return (
          <Card lift={false} className="flex h-full flex-col gap-4 pb-2">
            <h2 className="font-medium text-base">{title}</h2>
            {months.length === 0 ? (
              <p className="pb-3 text-muted text-sm">
                Todavía no hay meses con movimientos.
              </p>
            ) : (
              <CashColumns
                // A new period is read from its own last month.
                key={window.to}
                label={both ? "Entró y salió, mes a mes" : title}
                months={months}
                both={both}
                runningMonth={currentMonthKey()}
                currency={view.currency}
                tone={view.category ? categoryTone(view.category) : SPENDING_FILL}
                actions={(month) => {
                  const whole = monthRange(month.key) ?? view.range;
                  const to = Math.min(whole.to, window.to);
                  return (
                    <Link
                      to="/transacciones"
                      search={drilldown(
                        { ...view, day: undefined, range: { from: whole.from, to } },
                        both ? {} : { direction: "outgoing" },
                      )}
                      className={TEXT_LINK}
                    >
                      {both ? "Ver lo que entró y salió en" : "Ver los gastos de"}{" "}
                      {monthName(month.key)}
                      <ArrowRight className="size-3.5" aria-hidden />
                    </Link>
                  );
                }}
              />
            )}
          </Card>
        );
      }}
    </Block>
  );
}
