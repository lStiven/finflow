import { Link } from "@tanstack/react-router";
import { ArrowRight, X } from "lucide-react";
import { Money } from "@/components/Money";
import { Card } from "@/components/ui/Card";
import { differenceOf, signOf } from "@/lib/money";
import { TEXT_LINK } from "@/reports/HowAmIDoing";
import type { Recap } from "@/reports/recap";
import { monthName } from "@/reports/standing";

/** The month that closed, once, over the one that begins. */
export function RecapCard({
  recap,
  currency,
  previousName,
  nameOf,
  onClose,
}: {
  recap: Recap;
  currency: string;
  /** «octubre», the month it is compared with. */
  previousName: string;
  nameOf: (category: string) => string;
  onClose: () => void;
}) {
  const name = monthName(recap.month);
  const amount = (value: string) => (
    <Money amount={value} currency={currency} size="sm" className="text-sm" />
  );
  const difference =
    recap.previous === null ? null : (differenceOf(recap.spent, recap.previous) ?? "0");
  const [first, second] = recap.heaviest;

  return (
    <Card lift={false} className="pt-3 pb-2">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-medium text-base">Así fue {name}</h2>
        <button
          type="button"
          aria-label={`Cerrar el resumen de ${name}`}
          onClick={onClose}
          className="press -mr-3 grid size-11 shrink-0 place-items-center rounded-lg text-faint hover:text-text"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <p className="max-w-prose text-muted text-sm leading-relaxed">
        Gastaste {amount(recap.spent)}
        {difference === null || signOf(difference) === 0 ? null : (
          <>
            , {amount(difference.replace(/^-/, ""))}{" "}
            {signOf(difference) > 0 ? "más" : "menos"} que en {previousName}
          </>
        )}
        , y entraron {amount(recap.incoming)}.
        {first ? (
          <>
            {" "}
            Lo que más pesó: {nameOf(first.key)}, con {amount(first.amount)}
            {second ? (
              <>
                , y {nameOf(second.key)}, con {amount(second.amount)}
              </>
            ) : null}
            .
          </>
        ) : null}
      </p>
      <Link
        to="/reportes"
        search={{ periodo: "mes-pasado" }}
        onClick={onClose}
        className={TEXT_LINK}
      >
        Ver {name} completo
        <ArrowRight className="size-3.5" aria-hidden />
      </Link>
    </Card>
  );
}
