/**
 * «¿Cuánto puedo gastar?», once somebody has said what their month looks like.
 *
 * The figure the rest of this app was building towards, and the one that has
 * to be handled most carefully: **if it lies once, nobody looks at it again.**
 * Three decisions follow from that and they are the whole design of this card.
 *
 * **It is absent until somebody declares their month.** Not zero, not a
 * placeholder — a zero here reads as "you have nothing left to spend", which
 * is a real situation and not the one they are in. What stands in its place is
 * one line, and the form behind it: two fields nobody has asked for yet took a
 * whole phone screen at the end of this one, every day.
 *
 * **It shows its own arithmetic.** The breakdown opens in place: what you
 * expect to earn, what you are keeping, what you have spent, what you still
 * owe. A number somebody cannot check against their own head is a number they
 * abandon the first time it disagrees.
 *
 * **It never does the arithmetic itself.** `available` comes from the server
 * already computed. A second implementation here would be a second answer,
 * drifting from the first the day either one was fixed — and this is precisely
 * the figure where two answers is worse than none.
 */

import { useQuery } from "@tanstack/react-query";
import {
  Check,
  ChevronDown,
  ChevronRight,
  PiggyBank,
  Sparkles,
  Target,
  Wallet,
} from "lucide-react";
import { type SubmitEvent, useEffect, useId, useRef, useState } from "react";
import {
  type Allowance,
  allowanceQuery,
  type MonthlyPlan,
  planQuery,
  recurringQuery,
  useDeclarePlan,
  useForgetPlan,
} from "@/api/queries";
import { CountUpMoney } from "@/components/CountUpMoney";
import { Money } from "@/components/Money";
import { AmountField } from "@/components/ui/AmountField";
import { AskFirst } from "@/components/ui/AskFirst";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Collapse } from "@/components/ui/Collapse";
import { Failure } from "@/components/ui/Failure";
import { Sheet } from "@/components/ui/Sheet";
import { formatAmountInput, parseAmount } from "@/lib/amount";
import { bringIntoView } from "@/lib/bringIntoView";
import { cn } from "@/lib/cn";
import { focusInvalid } from "@/lib/focusInvalid";
import { useReducedMotion } from "@/lib/useReducedMotion";
import {
  type AllowanceTone,
  breakdownOf,
  incomeSuggestions,
  monthlyEquivalent,
  parseKept,
  perDay,
  toneOf,
  usedShare,
} from "@/plan/allowance";

const TONES: Record<AllowanceTone, { number: "plain" | "negative"; bar: string }> = {
  healthy: { number: "plain", bar: "bg-accent/70" },
  tight: { number: "plain", bar: "bg-warn" },
  over: { number: "negative", bar: "bg-outgoing/80" },
};

export function AllowanceCard() {
  // Read rather than suspended, and the route prefetches both so this is
  // normally a cache hit with no flash. What the plain query buys is the bad
  // day: a 5xx here leaves the card out instead of taking the whole dashboard
  // down with it — the same reason the suggestions on `/facturas` are not
  // suspended either. `undefined` is "still coming"; `null` is the server
  // saying nothing has been declared, which is a real answer.
  const { data: plan } = useQuery(planQuery);
  const { data: allowance } = useQuery(allowanceQuery);
  const [open, setOpen] = useState(false);
  // What the form was opened on. The plan changes under it as it is saved, and
  // the sheet must not change its words on the way down.
  const [asked, setAsked] = useState<{ plan: MonthlyPlan | null; id: number }>({
    plan: null,
    id: 0,
  });
  // How many times something here has changed the month, and what the figure
  // said before: the card then arrives, or rolls from one to the other.
  const [change, setChange] = useState({ count: 0, from: "0" });

  if (plan === undefined) return null;

  function ask() {
    setAsked(({ id }) => ({ plan: plan ?? null, id: id + 1 }));
    setOpen(true);
  }

  return (
    <>
      {plan === null ? (
        <Invitation key={change.count} arrived={change.count > 0} onAsk={ask} />
      ) : allowance ? (
        <Available
          key={change.count}
          allowance={allowance}
          from={change.from}
          arrived={change.count > 0}
          onEdit={ask}
          onForgotten={() =>
            setChange(({ count }) => ({ count: count + 1, from: "0" }))
          }
        />
      ) : null}

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={asked.plan ? "Cambiar el mes" : "¿Cuánto puedes gastar?"}
      >
        <PlanForm
          key={asked.id}
          plan={asked.plan}
          onSaved={() => {
            setChange(({ count }) => ({
              count: count + 1,
              from: asked.plan ? (allowance?.available ?? "0") : "0",
            }));
            setOpen(false);
          }}
        />
      </Sheet>
    </>
  );
}

/** Once the sheet has handed the page back, the focus goes to what changed. */
function useArrival<T extends HTMLElement>(arrived: boolean) {
  const target = useRef<T>(null);
  const reduced = useReducedMotion();

  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as it arrives
  useEffect(() => {
    if (!arrived) return;
    const timer = window.setTimeout(() => {
      if (!target.current) return;
      target.current.focus({ preventScroll: true });
      bringIntoView(target.current, reduced);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  return target;
}

function Invitation({ arrived, onAsk }: { arrived: boolean; onAsk: () => void }) {
  const button = useArrival<HTMLButtonElement>(arrived);

  return (
    <button
      ref={button}
      type="button"
      aria-haspopup="dialog"
      onClick={onAsk}
      className={cn(
        "press press-wide flex min-h-14 w-full items-center gap-3 rounded-card border border-line bg-surface px-5 text-left text-sm hover:bg-surface-raised",
        arrived && "rise",
      )}
    >
      <Target className="size-4 shrink-0 text-cyan" aria-hidden />
      <span className="min-w-0 flex-1">Calcular cuánto puedo gastar</span>
      <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden />
    </button>
  );
}

/**
 * The number, what is left of the month, and the subtraction behind it.
 *
 * The per-day figure is what turns the answer into the question actually
 * being asked. It disappears once there is nothing left: «-$40.000 por día»
 * is arithmetic, not an answer.
 */
function Available({
  allowance,
  from,
  arrived,
  onEdit,
  onForgotten,
}: {
  allowance: Allowance;
  from: string;
  arrived: boolean;
  onEdit: () => void;
  onForgotten: () => void;
}) {
  const forget = useForgetPlan();
  const figure = useArrival<HTMLElement>(arrived);
  const partsId = useId();
  const [parts, setParts] = useState(false);
  const tone = TONES[toneOf(allowance)];
  const daily = perDay(allowance);
  const rows = breakdownOf(allowance);

  return (
    <Card
      glow="accent"
      lift={false}
      className={cn("flex flex-col gap-4", arrived && "rise")}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <figure
          ref={figure}
          tabIndex={-1}
          className="flex min-w-0 flex-col gap-1 focus:outline-none"
        >
          <figcaption className="text-muted text-sm">Te queda para gastar</figcaption>
          <CountUpMoney
            amount={allowance.available}
            from={from}
            currency={allowance.currency}
            size="lg"
            tone={tone.number}
          />
        </figure>

        <div className="flex shrink-0 flex-col gap-1 sm:items-end sm:text-right">
          <span className="text-muted text-xs">
            {allowance.days_left === 1
              ? "queda 1 día del mes"
              : `quedan ${allowance.days_left} días del mes`}
          </span>
          {daily ? (
            <span className="text-faint text-xs">
              ≈ <Money amount={daily} currency={allowance.currency} size="sm" /> por día
            </span>
          ) : null}
        </div>
      </div>

      <div
        role="presentation"
        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-raised"
      >
        <div
          className={cn("share-bar h-full rounded-full", tone.bar)}
          style={{ "--share": usedShare(allowance) } as React.CSSProperties}
        />
      </div>

      <div className="-mb-2">
        <button
          type="button"
          aria-expanded={parts}
          aria-controls={partsId}
          onClick={() => setParts((is) => !is)}
          className="press flex min-h-11 items-center gap-1.5 text-muted text-xs hover:text-text"
        >
          <ChevronDown
            aria-hidden
            className={cn("chevron-turn size-3.5", parts && "rotate-180")}
          />
          De qué está hecho
        </button>

        <Collapse id={partsId} open={parts}>
          <dl className="flex flex-col gap-2 pt-1">
            {rows.map((row) => (
              <div
                key={row.label}
                className="flex items-baseline justify-between gap-3"
              >
                <dt className="min-w-0 truncate text-muted text-xs">
                  {row.subtracted ? "− " : ""}
                  {row.label}
                </dt>
                <dd className="shrink-0">
                  <Money
                    amount={row.amount}
                    currency={allowance.currency}
                    size="sm"
                    tone={row.subtracted ? "neutral" : "plain"}
                  />
                </dd>
              </div>
            ))}
          </dl>

          <div className="flex flex-col items-start gap-2 pt-4 pb-2">
            <Button variant="ghost" className="min-h-11 text-xs" onClick={onEdit}>
              Cambiar el mes
            </Button>
            <AskFirst
              label="Quitar"
              tone="warn"
              question="¿Quitar este cálculo?"
              yes="Sí, quitarlo"
              working="Quitando…"
              onYes={async () => {
                await forget.mutateAsync();
                onForgotten();
              }}
            >
              Se borran los dos montos que escribiste. Tus movimientos y tus saldos no
              cambian.
            </AskFirst>
          </div>
        </Collapse>
      </div>
    </Card>
  );
}

type Wrong = { expected?: string; target?: string };

/**
 * The two numbers only its owner knows.
 *
 * The income field can be filled from what the detector already found: a
 * salary is a recurring series like any other. It is a **suggestion** — the
 * figure lands in an editable field, and a fortnightly salary is converted to
 * what a month of it is worth, which is an approximation nobody is asked to
 * trust.
 */
function PlanForm({
  plan,
  onSaved,
}: {
  plan: MonthlyPlan | null;
  onSaved: () => void;
}) {
  const declare = useDeclarePlan();
  const form = useRef<HTMLFormElement>(null);
  const currency = plan?.currency ?? "COP";
  // Not suspended and not blocking: the form works with no suggestions at
  // all, and a detector that is slow or down must not hold up the one screen
  // somebody opened to state their month.
  const { data: detected } = useQuery(recurringQuery);
  const suggestions = incomeSuggestions(detected?.series ?? [], currency);

  const [expected, setExpected] = useState(
    plan ? formatAmountInput(plan.expected_income) : "",
  );
  const [target, setTarget] = useState(
    plan && Number(plan.savings_target) > 0
      ? formatAmountInput(plan.savings_target)
      : "",
  );
  const [wrong, setWrong] = useState<Wrong>({});

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (declare.isPending) return;

    const income = parseAmount(expected);
    // Empty *and* zero are real answers here, unlike the income: most people
    // are not setting anything aside, and both ways of saying so have to work.
    const kept = parseKept(target);
    const found: Wrong = {
      ...(income === null && {
        expected: "Escribe cuánto esperas que entre este mes.",
      }),
      ...(kept === null
        ? { target: "Tiene que ser un número." }
        : income !== null &&
          Number(kept) > Number(income) && {
            target: "No puedes guardar más de lo que esperas que entre.",
          }),
    };
    setWrong(found);

    if (income === null || kept === null || Object.keys(found).length > 0) {
      focusInvalid(form.current);
      return;
    }

    declare.mutate(
      { expected_income: income, currency, savings_target: kept },
      { onSuccess: onSaved },
    );
  }

  return (
    <form ref={form} noValidate onSubmit={submit} className="flex flex-col gap-4 pt-1">
      <p className="text-muted text-sm leading-relaxed">
        A lo que esperas que entre le descontamos lo que guardas, lo que ya gastaste y
        lo que tus facturas todavía deben.{" "}
        <strong className="text-text">No mueve ningún saldo.</strong>
      </p>

      <AmountField
        label="Esperas que entren"
        icon={Wallet}
        value={expected}
        placeholder="5.000.000"
        error={wrong.expected}
        onChange={(value) => {
          setExpected(value);
          setWrong({});
        }}
      />

      {suggestions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-faint text-xs">Lo que se repite en tu historial:</span>
          {suggestions.map((found) => (
            <button
              key={found.key}
              type="button"
              onClick={() => {
                setExpected(formatAmountInput(monthlyEquivalent(found)));
                setWrong({});
              }}
              aria-label={`Usar ${found.name} como ingreso esperado`}
              className="press flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-muted text-xs hover:bg-surface-raised hover:text-text"
            >
              <Sparkles className="size-3" aria-hidden />
              <span className="max-w-32 truncate">{found.name}</span>
              <Money amount={monthlyEquivalent(found)} currency={currency} size="sm" />
            </button>
          ))}
        </div>
      ) : null}

      <AmountField
        label="Quieres guardar"
        icon={PiggyBank}
        value={target}
        placeholder="0"
        hint="Opcional. Sale de lo que puedes gastar, pero no mueve la plata a ninguna parte."
        error={wrong.target}
        onChange={(value) => {
          setTarget(value);
          setWrong({});
        }}
      />

      <Failure error={declare.error} />

      <Button
        type="submit"
        full
        busy={declare.isPending ? (plan ? "Guardando…" : "Calculando…") : false}
      >
        {plan ? (
          <Check className="size-4" aria-hidden />
        ) : (
          <Target className="size-4" aria-hidden />
        )}
        {plan ? "Guardar" : "Calcular"}
      </Button>
    </form>
  );
}
