import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import { type RecurringSeries, recurringQuery, useDeclareBill } from "@/api/queries";
import {
  asDeclaration,
  type Certainty,
  certaintyOf,
  evidenceLabel,
  nextChargeLabel,
  suggestions,
} from "@/bills/detected";
import { cadenceLabel } from "@/bills/schedule";
import { Money } from "@/components/Money";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Collapse } from "@/components/ui/Collapse";
import { Failure } from "@/components/ui/Failure";
import { cn } from "@/lib/cn";
import { formatIsoDayMonth } from "@/lib/dates";

/**
 * What looks like it repeats, and is not declared yet.
 *
 * Everything above it is somebody's own statement about their money; this is
 * the app guessing from the ledger. So it sits last, it proposes rather than
 * does, and accepting one is the same call the form makes. While it loads, or
 * if it fails, there is nothing here: the screen is about the bills.
 */
export function Suggestions({ today }: { today: string }) {
  const { data } = useQuery(recurringQuery);
  const [showDeclared, setShowDeclared] = useState(false);
  const found = suggestions(data?.series ?? []);
  const proposed = found.filter((each) => each.bill_id === null);
  const declared = found.filter((each) => each.bill_id !== null);

  if (found.length === 0) return null;

  return (
    <Card
      role="region"
      lift={false}
      aria-labelledby="bills-detected"
      data-flip="detected"
      className="px-4 py-4 sm:px-6 sm:py-5"
    >
      <h2 id="bills-detected" className="font-semibold text-base">
        Parece que se repiten
      </h2>
      <p className="mt-0.5 text-muted text-sm leading-relaxed">
        {proposed.length > 0
          ? "Salen de tu historial. Nada se declara sin ti."
          : "Todo lo que se repite en tu historial ya está declarado."}
      </p>

      <ul>
        {proposed.map((series) => (
          <Suggestion key={series.key} series={series} today={today} />
        ))}
      </ul>

      {declared.length > 0 ? (
        <>
          <button
            type="button"
            onClick={() => setShowDeclared((open) => !open)}
            aria-expanded={showDeclared}
            className="press press-wide mt-1 flex min-h-11 w-full items-center justify-between gap-3 rounded-lg text-left text-muted text-sm hover:text-text"
          >
            {declared.length} ya {declared.length === 1 ? "declarada" : "declaradas"}
            <ChevronDown
              aria-hidden
              className={cn("chevron-turn size-4", showDeclared && "rotate-180")}
            />
          </button>
          <Collapse open={showDeclared}>
            <ul>
              {declared.map((series) => (
                <Suggestion key={series.key} series={series} today={today} />
              ))}
            </ul>
          </Collapse>
        </>
      ) : null}
    </Card>
  );
}

/** How sure the detector is, in the one word a reader acts on. */
const CERTAINTY: Record<Certainty, string> = {
  high: "Muy probable",
  medium: "Probable",
  low: "Puede ser",
};

/**
 * One suggestion, with the evidence that earns the trust: «4 cobros, ninguno
 * faltó» is something somebody can check against their own bank. A varying
 * charge says «≈», because «about ninety thousand» is a different promise.
 */
function Suggestion({ series, today }: { series: RecurringSeries; today: string }) {
  const declare = useDeclareBill();

  return (
    <li className="border-line border-b py-3.5 last:border-b-0">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 sm:grid-cols-[minmax(0,1fr)_auto_8.5rem] sm:items-center sm:gap-x-6">
        <div className="min-w-0">
          <p
            className="truncate font-medium text-base leading-snug"
            title={series.name}
          >
            {series.name}
          </p>
          <p className="mt-0.5 text-faint text-sm leading-snug">
            {CERTAINTY[certaintyOf(series)]}: {evidenceLabel(series)}.{" "}
            {cadenceLabel(series.cadence)},{" "}
            {nextChargeLabel(series, formatIsoDayMonth(series.next_due_on), today)}.
          </p>
        </div>
        <span className="flex items-baseline justify-end gap-1 sm:col-start-3">
          {series.variable ? (
            <span className="text-muted text-sm">
              <span aria-hidden>≈</span>
              <span className="sr-only">Cerca de</span>
            </span>
          ) : null}
          <Money amount={series.amount} currency={series.currency} size="sm" />
        </span>
        {series.bill_id === null ? (
          <Button
            variant="ghost"
            className="col-span-2 mt-3 justify-self-start sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:mt-0"
            aria-label={`Declarar ${series.name} como factura`}
            // Until the list comes back with it marked: pressing it again in
            // between would declare it twice.
            disabled={declare.isSuccess}
            busy={declare.isPending ? "Declarando…" : false}
            onClick={() => declare.mutate(asDeclaration(series))}
          >
            {declare.isSuccess ? <Check className="size-4" aria-hidden /> : null}
            {declare.isSuccess ? "Declarada" : "Declarar"}
          </Button>
        ) : null}
      </div>
      <Failure error={declare.error} />
    </li>
  );
}
