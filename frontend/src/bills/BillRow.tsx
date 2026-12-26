import { Pause, Pencil, Play, Snowflake, Trash2, Zap, ZapOff } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import {
  type Bill,
  useForgetBill,
  usePauseBill,
  useSetBillAutopay,
} from "@/api/queries";
import { Details } from "@/bills/Details";
import { lookOf } from "@/bills/look";
import { billState, cadenceLabel, daysUntil, whenLabel } from "@/bills/schedule";
import type { BillNames } from "@/bills/useBillNames";
import { Money } from "@/components/Money";
import { Button } from "@/components/ui/Button";
import { Collapse } from "@/components/ui/Collapse";
import { Failure } from "@/components/ui/Failure";
import { HoldButton } from "@/components/ui/HoldButton";
import { cn } from "@/lib/cn";
import { formatIsoDayMonth } from "@/lib/dates";

/** One line saying what comes next for this bill, or why nothing does. */
function outlook(bill: Bill, today: string): string {
  const state = billState(bill);

  if (state === "paused") return "En pausa: no predice cobros";
  if (state === "frozen") return "Cuenta cerrada";

  const due = bill.next_occurrence?.due_on;
  const near = due !== undefined && Math.abs(daysUntil(due, today)) <= 1;
  const next = due
    ? `Próximo: ${near ? whenLabel(due, today) : formatIsoDayMonth(due)}`
    : "Sin próximo cobro";

  return bill.autopay ? `${next}. Se cobra sola` : next;
}

/**
 * A declared bill: what it is, and everything that can be changed about it.
 *
 * Nothing here pays anything. A bill is not a charge of a month, so a button
 * on it could not say which month it meant; paying lives in the month's line.
 */
export function BillRow({
  bill,
  names,
  today,
  arrived,
  onEdit,
  onMoved,
  onGone,
}: {
  bill: Bill;
  names: BillNames;
  today: string;
  arrived: boolean;
  onEdit: (bill: Bill) => void;
  /** It went to the other group: the list follows it there. */
  onMoved: (billId: string) => void;
  onGone: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<"arm" | "forget" | null>(null);
  const pause = usePauseBill();
  const forget = useForgetBill();
  const autopay = useSetBillAutopay();
  const actions = useRef<HTMLDivElement>(null);
  const asked = useRef<"arm" | "forget" | null>(null);

  const paused = bill.status === "paused";
  const incoming = bill.direction === "incoming";
  const look = lookOf({ category: bill.category, direction: bill.direction });
  const Icon = bill.frozen ? Snowflake : look.icon;

  // The question takes the place of the buttons, and gives the focus back.
  useEffect(() => {
    const was = asked.current;
    asked.current = asking;
    if (asking !== null) {
      document.getElementById(`${id}-${asking}`)?.focus({ preventScroll: true });
    } else if (was !== null) {
      actions.current
        ?.querySelector<HTMLElement>(`[data-asks="${was}"]`)
        ?.focus({ preventScroll: true });
    }
  }, [asking, id]);

  function remove() {
    if (forget.isPending) return;
    forget
      .mutateAsync(bill.id)
      .then(onGone)
      // A failure is on screen already, through `forget.error`.
      .catch(() => {});
  }

  return (
    <li
      data-flip={bill.id}
      className={cn(
        "relative border-line border-b last:border-b-0",
        arrived && "arrived",
      )}
    >
      <button
        type="button"
        data-focus
        onClick={() => setOpen((is) => !is)}
        aria-expanded={open}
        aria-controls={`${id}-more`}
        className="press press-wide relative flex min-h-17 w-full items-center gap-3 rounded-lg py-2.5 text-left"
      >
        <span
          aria-hidden
          className={cn(
            "grid size-10 shrink-0 place-items-center rounded-xl",
            paused || bill.frozen ? "bg-surface-raised text-faint" : look.badge,
          )}
        >
          <Icon className="size-[1.125rem]" />
        </span>
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "block truncate font-medium text-base leading-snug",
              paused && "text-muted",
            )}
            title={bill.name}
          >
            {bill.name}
          </span>
          <span
            className={cn(
              "block text-sm leading-snug",
              billState(bill) === "frozen" ? "text-warn" : "text-faint",
            )}
          >
            {outlook(bill, today)}
          </span>
        </span>
        <Money
          amount={bill.amount}
          currency={bill.currency}
          size="sm"
          signed={incoming}
          tone={incoming ? "positive" : paused ? "neutral" : "plain"}
        />
      </button>

      <Collapse id={`${id}-more`} open={open}>
        <div className="relative flex flex-col gap-4 pt-1 pb-5 sm:pl-13">
          <Details
            rows={[
              ["Cada cuánto", cadenceLabel(bill.cadence)],
              [incoming ? "Quién te paga" : "Quién te cobra", names.merchant(bill)],
              [incoming ? "Entra a" : "Sale de", names.account(bill)],
              ["Categoría", names.category(bill)],
              ["Monto", bill.variable_amount ? "Cambia cada mes" : null],
            ]}
          />

          <div>
            <Collapse open={asking === null}>
              <div ref={actions} className="flex flex-wrap gap-2">
                <Button
                  variant="ghost"
                  aria-label={`Editar ${bill.name}`}
                  onClick={() => onEdit(bill)}
                >
                  <Pencil className="size-4" aria-hidden />
                  Editar
                </Button>
                <Button
                  variant="ghost"
                  aria-label={`${paused ? "Reanudar" : "Pausar"} ${bill.name}`}
                  busy={
                    pause.isPending ? (paused ? "Reanudando…" : "Pausando…") : false
                  }
                  onClick={() =>
                    pause
                      .mutateAsync({ billId: bill.id, paused: !paused })
                      .then(() => onMoved(bill.id))
                      // A failure is on screen already, through `pause.error`.
                      .catch(() => {})
                  }
                >
                  {paused ? (
                    <Play className="size-4" aria-hidden />
                  ) : (
                    <Pause className="size-4" aria-hidden />
                  )}
                  {paused ? "Reanudar" : "Pausar"}
                </Button>
                <Button
                  variant="ghost"
                  data-asks="arm"
                  aria-label={`${bill.autopay ? "No cobrar sola" : "Cobrar sola"} ${bill.name}`}
                  disabled={paused}
                  busy={autopay.isPending ? "Guardando…" : false}
                  onClick={() => {
                    if (bill.autopay) {
                      autopay.mutate({ billId: bill.id, enabled: false });
                    } else {
                      autopay.reset();
                      setAsking("arm");
                    }
                  }}
                >
                  {bill.autopay ? (
                    <ZapOff className="size-4" aria-hidden />
                  ) : (
                    <Zap className="size-4" aria-hidden />
                  )}
                  {bill.autopay ? "No cobrar sola" : "Cobrar sola"}
                </Button>
                <HoldButton
                  data-asks="forget"
                  aria-label={`Borrar ${bill.name}`}
                  disabled={forget.isPending}
                  onHold={remove}
                  onTap={() => {
                    forget.reset();
                    setAsking("forget");
                  }}
                >
                  <Trash2 className="size-4" aria-hidden />
                  {forget.isPending ? "Borrando…" : "Borrar"}
                </HoldButton>
              </div>
              {paused && !bill.autopay ? (
                <p className="mt-2 text-faint text-sm">
                  Para que se cobre sola, reanúdala primero.
                </p>
              ) : null}
            </Collapse>

            {/* The warning is the point of the step. Arming is the only switch
              that ends in money moving without anybody pressing anything. */}
            <Collapse open={asking === "arm"}>
              <Question
                id={`${id}-arm`}
                onCancel={() => setAsking(null)}
                confirm={
                  <Button
                    aria-label={`Sí, cobrar sola ${bill.name}`}
                    busy={autopay.isPending ? "Guardando…" : false}
                    onClick={() =>
                      autopay.mutate(
                        { billId: bill.id, enabled: true },
                        { onSuccess: () => setAsking(null) },
                      )
                    }
                  >
                    Sí, que se cobre sola
                  </Button>
                }
              >
                Cada cobro{" "}
                <strong className="text-text">escribirá un movimiento</strong>: mueve el
                saldo y cuenta como gasto del mes. Espera unos días por si el banco te
                avisa, y empieza desde el próximo cobro.
              </Question>
            </Collapse>

            <Collapse open={asking === "forget"}>
              <Question
                id={`${id}-forget`}
                onCancel={() => setAsking(null)}
                confirm={
                  <Button
                    variant="ghost"
                    className="text-outgoing"
                    aria-label={`Sí, borrar ${bill.name}`}
                    busy={forget.isPending ? "Borrando…" : false}
                    onClick={remove}
                  >
                    Sí, borrar
                  </Button>
                }
              >
                ¿Borrar «{bill.name}»? No borra ningún movimiento.
              </Question>
            </Collapse>
          </div>

          <Failure error={pause.error ?? forget.error ?? autopay.error} />
        </div>
      </Collapse>
    </li>
  );
}

function Question({
  id,
  confirm,
  onCancel,
  children,
}: {
  id: string;
  confirm: React.ReactNode;
  onCancel: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <p
        id={id}
        tabIndex={-1}
        className="text-muted text-sm leading-relaxed focus:outline-none"
      >
        {children}
      </p>
      <div className="flex flex-wrap gap-2">
        {confirm}
        <Button variant="quiet" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}
