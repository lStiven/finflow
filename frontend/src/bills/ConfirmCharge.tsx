import { Link } from "@tanstack/react-router";
import { Check, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { BillOccurrence } from "@/api/queries";
import { AmountField } from "@/components/ui/AmountField";
import { Button } from "@/components/ui/Button";
import { Failure } from "@/components/ui/Failure";
import { formatAmountInput, parseAmount } from "@/lib/amount";

/**
 * Confirming a charge, with the chance to correct the figure.
 *
 * Prefilled with what the bill says, because that is right most months. It is
 * the *amount* and not the date that can be changed: the date is the charge's
 * identity, and correcting that would be a different charge.
 */
export function ConfirmCharge({
  occurrence,
  name,
  bankReports,
  busy,
  error,
  takeFocus = false,
  onCancel,
  onConfirm,
}: {
  occurrence: BillOccurrence;
  name: string;
  /** Marking it first and then receiving the email counts the money twice. */
  bankReports: boolean;
  busy: boolean;
  error: Error | null;
  /** When the button that opened it gave it its own place. */
  takeFocus?: boolean;
  onCancel: () => void;
  onConfirm: (amount: string | undefined) => void;
}) {
  const [amount, setAmount] = useState(formatAmountInput(occurrence.amount));
  const [wrong, setWrong] = useState<string | null>(null);
  const incoming = occurrence.direction === "incoming";
  const form = useRef<HTMLFormElement>(null);

  // The form and not its field: on a phone that would raise the keyboard over
  // a figure that is right most months.
  useEffect(() => {
    if (takeFocus) form.current?.focus({ preventScroll: true });
  }, [takeFocus]);

  function submit() {
    if (busy) return;
    const parsed = parseAmount(amount);
    if (parsed === null) {
      setWrong("Tiene que ser un número mayor que cero.");
      return;
    }
    setWrong(null);
    onConfirm(parsed === occurrence.amount ? undefined : parsed);
  }

  return (
    <form
      ref={form}
      tabIndex={-1}
      noValidate
      aria-label={`Confirmar ${name}`}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !busy) onCancel();
      }}
      className="flex flex-col gap-3 pt-1 pb-4 focus:outline-none"
    >
      {bankReports ? (
        <p className="flex items-start gap-2 text-sm text-warn leading-relaxed">
          <TriangleAlert aria-hidden className="mt-1 size-3.5 shrink-0" />
          {incoming
            ? "Tu banco avisa este ingreso. Si lo marcas y luego llega el correo, se cuenta dos veces."
            : "Tu banco avisa este cobro. Si lo marcas y luego llega el correo, se cuenta dos veces."}
        </p>
      ) : null}

      <AmountField
        label={incoming ? "¿Cuánto llegó?" : "¿Cuánto salió?"}
        aria-label={`Monto de ${name}`}
        value={amount}
        error={wrong}
        onChange={(value) => {
          setAmount(value);
          setWrong(null);
        }}
      />

      <p className="text-faint text-sm leading-relaxed">
        {incoming
          ? "Escribe un movimiento: cuenta como ingreso y sube el saldo."
          : "Escribe un movimiento: cuenta como gasto y baja el saldo."}{" "}
        Se puede deshacer.
        {incoming ? null : (
          <>
            {" "}
            ¿Solo querías apartar la plata?{" "}
            <Link to="/presupuestos" className="text-cyan hover:underline">
              Eso es un presupuesto
            </Link>
            .
          </>
        )}
      </p>

      <Failure error={error} />

      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={busy ? "Registrando…" : false}>
          <Check className="size-4" aria-hidden />
          Confirmar
        </Button>
        <Button variant="quiet" onClick={onCancel} disabled={busy}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
