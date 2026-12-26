import type { CSSProperties } from "react";
import type { BillTotal } from "@/api/queries";
import { settledShare } from "@/bills/schedule";
import { CountUpMoney } from "@/components/CountUpMoney";
import { Money } from "@/components/Money";
import { formatMoney, isZero } from "@/lib/money";

/** Pesos lead when there are any: every other currency is the odd one out. */
function leadFirst(totals: readonly BillTotal[]): BillTotal[] {
  return [...totals].sort(
    (a, b) => Number(b.currency === "COP") - Number(a.currency === "COP"),
  );
}

/**
 * What is still to pay, out of what the month costs.
 *
 * Two figures on purpose, and never one: what is left answers «¿cuánto necesito
 * todavía?» and the whole answers «¿cuánto me cuesta vivir un mes?». Both are
 * the server's. Currencies are shown apart, because adding them needs a rate
 * this app does not have; the bar is the first one's.
 */
export function MonthSummary({ totals }: { totals: readonly BillTotal[] }) {
  const [main, ...others] = leadFirst(totals);

  if (!main) {
    return <p className="text-muted text-sm">No hay nada que pagar en este mes.</p>;
  }

  const clear = totals.every((each) => isZero(each.outstanding));
  const share = settledShare(main.expected, main.outstanding);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <figure>
          <figcaption className="text-muted text-sm">
            {clear ? "No falta nada por pagar" : "Falta por pagar"}
          </figcaption>
          <CountUpMoney
            amount={main.outstanding}
            currency={main.currency}
            size="lg"
            className="mt-1"
          />
          {others
            .filter((each) => !isZero(each.outstanding))
            .map((each) => (
              <span key={each.currency} className="mt-1 block">
                <Money
                  amount={each.outstanding}
                  currency={each.currency}
                  size="sm"
                  className="text-lg"
                />
              </span>
            ))}
        </figure>
        <p className="text-muted text-sm sm:pb-1">
          de{" "}
          {leadFirst(totals)
            .map((each) => formatMoney(each.expected, each.currency))
            .join(" y ")}{" "}
          que cuesta el mes
        </p>
      </div>

      <div
        role="progressbar"
        aria-label="Parte del mes ya pagada"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(share * 100)}
        className="mt-4 h-2 w-full overflow-hidden rounded-full bg-surface-raised"
      >
        <div
          className="share-bar h-full rounded-full bg-incoming"
          style={{ "--share": share } as CSSProperties}
        />
      </div>
    </div>
  );
}
