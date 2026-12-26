import { Check, Target, Wallet } from "lucide-react";
import { type SubmitEvent, useEffect, useRef, useState } from "react";
import { useDeclareBudget } from "@/api/queries";
import { AmountField } from "@/components/ui/AmountField";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Failure } from "@/components/ui/Failure";
import { parseAmount } from "@/lib/amount";
import { focusInvalid } from "@/lib/focusInvalid";

/**
 * The first cap, in one figure and one tap.
 *
 * The easiest one needs a single number, a ceiling over everything spent in the
 * month, so that is all this asks. Choosing categories stays one tap away.
 */
export function FirstBudget({
  takeFocus,
  onDeclared,
  onChooseCategories,
}: {
  /** The last cap was just removed, and the button that did it with it. */
  takeFocus: boolean;
  onDeclared: (id: string) => void;
  onChooseCategories: () => void;
}) {
  const declare = useDeclareBudget();
  const form = useRef<HTMLFormElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [limit, setLimit] = useState("");
  const [error, setError] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as it appears
  useEffect(() => {
    if (takeFocus) title.current?.focus({ preventScroll: true });
  }, []);

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (declare.isPending) return;
    const parsed = parseAmount(limit);
    setError(parsed === null ? "Escribe un número mayor que cero." : null);
    if (parsed === null) {
      focusInvalid(form.current);
      return;
    }

    // Not a callback of `mutate`: this card is gone by the time the list has
    // the cap, and a callback goes with it.
    declare
      .mutateAsync({
        name: "Todo el mes",
        limit: parsed,
        currency: "COP",
        categories: [],
        accounts: [],
        icon: "",
        month: null,
        warn_at: 80,
      })
      .then((saved) => onDeclared(saved.id))
      // A failure is on screen already, through `declare.error`.
      .catch(() => {});
  }

  return (
    <Card lift={false} className="rise p-6 sm:p-8">
      <form ref={form} noValidate onSubmit={submit} className="flex flex-col gap-5">
        <div className="flex items-start gap-4">
          <span
            aria-hidden
            className="grid size-12 shrink-0 place-items-center rounded-2xl bg-accent/15 ring-1 ring-accent/30"
          >
            <Target className="size-5 text-accent" />
          </span>
          <div className="min-w-0">
            <h2
              ref={title}
              tabIndex={-1}
              className="font-semibold text-lg tracking-tight focus:outline-none"
            >
              Empieza con un tope para todo el mes
            </h2>
            <p className="mt-1 text-muted text-sm">
              Sin elegir categorías: cuenta todo lo que gastes.
            </p>
          </div>
        </div>

        <AmountField
          label="¿Cuánto quieres gastar como máximo al mes?"
          icon={Wallet}
          placeholder="2.000.000"
          value={limit}
          error={error}
          onChange={(value) => {
            setLimit(value);
            setError(null);
          }}
        />

        <Failure error={declare.error} />

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button type="submit" busy={declare.isPending ? "Poniendo…" : false}>
            <Check className="size-4" aria-hidden />
            Poner el tope
          </Button>
          <Button variant="quiet" onClick={onChooseCategories}>
            Prefiero elegir categorías
          </Button>
        </div>
      </form>
    </Card>
  );
}
