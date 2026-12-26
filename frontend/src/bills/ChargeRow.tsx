import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, CircleSlash, Minus, RotateCcw } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { Bill, BillOccurrence } from "@/api/queries";
import { ConfirmCharge } from "@/bills/ConfirmCharge";
import { Details } from "@/bills/Details";
import { keyOf, whoAnswers } from "@/bills/month";
import {
  chargedAmount,
  chargeVerbs,
  doneHow,
  dueLabel,
  isMatched,
  isSettled,
  paymentMode,
  pendingHint,
} from "@/bills/schedule";
import { useAnswerCharge } from "@/bills/useAnswerCharge";
import type { BillNames } from "@/bills/useBillNames";
import { Money } from "@/components/Money";
import { Button } from "@/components/ui/Button";
import { Collapse } from "@/components/ui/Collapse";
import { Failure } from "@/components/ui/Failure";
import { cn } from "@/lib/cn";
import { formatIsoDayMonth } from "@/lib/dates";
import { useSwipe } from "@/lib/useSwipe";

/**
 * One charge on its day, in the month's line.
 *
 * Two things to press, and they are not the same question. The circle is «ya lo
 * pagué» and opens the confirmation; the row is «¿qué es esto?» and opens what
 * is known about it, with everything else that can be done. Swiping does the
 * same two things with a finger: right opens the confirmation, and never pays;
 * left says «este mes no», which moves no money and is undone from the row.
 */
export function ChargeRow({
  occurrence,
  bill,
  names,
  today,
  showDay,
  first,
  last,
  fresh,
  arrived,
  onAct,
}: {
  occurrence: BillOccurrence;
  bill: Bill | undefined;
  names: BillNames;
  today: string;
  /** Off when the row above is the same day: a date is said once. */
  showDay: boolean;
  first: boolean;
  last: boolean;
  /** Just answered here: its check draws itself and its undo is in sight. */
  fresh: boolean;
  arrived: boolean;
  onAct: (key: string) => void;
}) {
  const settled = isSettled(occurrence);
  const [panel, setPanel] = useState<"pay" | "detail" | null>(
    fresh && settled ? "detail" : null,
  );
  const id = useId();
  const line = useRef<HTMLDivElement>(null);
  const circle = useRef<HTMLButtonElement>(null);
  const answer = useAnswerCharge(occurrence, onAct);

  const name = bill?.name ?? "Factura";
  const verbs = chargeVerbs(occurrence);
  const mode = bill ? paymentMode(bill, occurrence.due_on) : "manual";
  const incoming = occurrence.direction === "incoming";
  const paid = occurrence.state === "paid";
  const matched = isMatched(occurrence);

  const toggle = (which: "pay" | "detail") =>
    setPanel((open) => (open === which ? null : which));

  const swipe = useSwipe(
    line,
    (side) => {
      if (side === "right") setPanel("pay");
      else answer.run("skip");
    },
    !settled && answer.doing === null,
  );

  const day = formatIsoDayMonth(occurrence.due_on);

  return (
    <li
      data-flip={keyOf(occurrence)}
      data-done={settled}
      data-first={first}
      data-last={last}
      data-fresh={fresh}
      className={cn(
        "month-row -mx-2 overflow-x-clip px-2",
        fresh && "z-10",
        arrived && "arrived",
      )}
    >
      <div
        ref={line}
        {...swipe}
        className="swipe-row group/swipe relative grid touch-pan-y grid-cols-[2.5rem_2.75rem_minmax(0,1fr)] items-start"
      >
        <time dateTime={occurrence.due_on} className="pt-2 text-sm leading-tight">
          {showDay ? (
            <>
              <span className="block font-semibold tabular-nums">
                {Number(occurrence.due_on.slice(8))}
              </span>
              <span className="block text-faint text-xs">{day.split(" ").at(-1)}</span>
            </>
          ) : (
            <span className="sr-only">{day}</span>
          )}
        </time>

        {settled ? (
          <span aria-hidden className="relative z-10 grid size-11 place-items-center">
            <span
              className={cn(
                "grid size-6 place-items-center rounded-full",
                fresh && "pop",
                paid
                  ? "bg-incoming text-ink"
                  : "border-2 border-faint bg-surface text-faint",
              )}
            >
              {paid ? <CheckMark drawn={!fresh} /> : <Minus className="size-3" />}
            </span>
          </span>
        ) : (
          <button
            ref={circle}
            type="button"
            data-focus
            onClick={() => toggle("pay")}
            aria-label={`${verbs.settle} ${name}`}
            aria-expanded={panel === "pay"}
            aria-controls={`${id}-pay`}
            className="press group/tick relative z-10 grid size-11 place-items-center rounded-full"
          >
            <span
              className={cn(
                "grid size-6 place-items-center rounded-full border-2 bg-surface text-incoming",
                mode === "automatic" ? "border-accent" : "border-muted",
                mode === "bank" && "border-dashed",
              )}
            >
              <Check
                aria-hidden
                className={cn(
                  "press size-3.5 group-hover/tick:opacity-100",
                  panel === "pay" ? "opacity-100" : "opacity-0",
                )}
              />
            </span>
          </button>
        )}

        <button
          type="button"
          data-focus={settled ? "" : undefined}
          onClick={() => toggle("detail")}
          aria-expanded={panel === "detail"}
          aria-controls={`${id}-detail`}
          className="press press-wide min-h-11 min-w-0 rounded-lg py-2 pl-1.5 text-left"
        >
          <span className="flex items-baseline justify-between gap-3">
            <span
              className={cn(
                "min-w-0 truncate font-medium text-base leading-snug",
                settled && "text-muted",
              )}
            >
              {name}
            </span>
            <Money
              amount={chargedAmount(occurrence)}
              currency={occurrence.currency}
              size="sm"
              signed={incoming}
              tone={incoming ? "positive" : settled ? "neutral" : "plain"}
            />
          </span>
          <span className="block text-faint text-sm leading-snug">
            {settled
              ? doneHow(occurrence, bill)
              : `${dueLabel(occurrence, today)}, ${whoAnswers(occurrence, bill)}`}
          </span>
        </button>

        {settled ? null : (
          <>
            <SwipeHint side="left" icon={Check} label={verbs.settle} />
            <SwipeHint side="right" icon={CircleSlash} label="Este mes no" />
          </>
        )}
      </div>

      <div className="pl-[5.625rem]">
        {settled ? null : (
          <Collapse id={`${id}-pay`} open={panel === "pay"}>
            <ConfirmCharge
              occurrence={occurrence}
              name={name}
              bankReports={mode === "bank"}
              busy={answer.doing === "pay"}
              error={answer.error}
              onCancel={() => {
                setPanel(null);
                circle.current?.focus();
              }}
              onConfirm={(amount) => answer.run("pay", amount)}
            />
          </Collapse>
        )}

        <Collapse id={`${id}-detail`} open={panel === "detail"} instant={fresh}>
          <div className="flex flex-col gap-3 pt-1 pb-4">
            {settled ? null : (
              <p className="text-muted text-sm leading-relaxed">
                {pendingHint(mode, occurrence, formatIsoDayMonth)}
              </p>
            )}
            {bill ? (
              <Details
                rows={[
                  [incoming ? "Entra a" : "Sale de", names.account(bill)],
                  ["Categoría", names.category(bill)],
                ]}
              />
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              {settled ? (
                <Button
                  variant="ghost"
                  aria-label={`${paid ? verbs.undo : "Sí va este mes"} ${name}`}
                  busy={answer.doing ? "Deshaciendo…" : false}
                  onClick={() =>
                    answer.run(paid ? (matched ? "unlink" : "unpay") : "unskip")
                  }
                >
                  <RotateCcw className="size-4" aria-hidden />
                  {paid ? verbs.undo : "Sí va este mes"}
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  aria-label={`Este mes no ${name}`}
                  busy={answer.doing === "skip" ? "Quitando…" : false}
                  onClick={() => answer.run("skip")}
                >
                  <CircleSlash className="size-4" aria-hidden />
                  Este mes no
                </Button>
              )}
              {paid && occurrence.movement_id ? (
                <Link
                  to="/transacciones/$transactionId"
                  params={{ transactionId: occurrence.movement_id }}
                  className="press inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-cyan text-sm hover:bg-surface-raised"
                >
                  Ver el movimiento
                  <ArrowRight className="size-3.5" aria-hidden />
                </Link>
              ) : null}
            </div>
          </div>
        </Collapse>

        {/* Skipping by swipe has no panel open to say it failed in. */}
        {panel === "pay" || !answer.error ? null : (
          <div className="pb-4">
            <Failure error={answer.error} />
          </div>
        )}
      </div>
    </li>
  );
}

function CheckMark({ drawn }: { drawn: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth={3.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path
        className={drawn ? undefined : "draw-check"}
        pathLength={1}
        d="M5 12.5l4.5 4.5L19 7.5"
      />
    </svg>
  );
}

/** What letting go will do, coming in from the edge the row is leaving. */
function SwipeHint({
  side,
  icon: Icon,
  label,
}: {
  side: "left" | "right";
  icon: typeof Check;
  label: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "press absolute inset-y-0 grid w-20 place-content-center justify-items-center gap-0.5 text-center text-faint text-xs leading-tight opacity-0 group-data-[swiping=true]/swipe:opacity-100",
        side === "left"
          ? "right-full group-data-[ready=true]/swipe:text-incoming"
          : "left-full group-data-[ready=true]/swipe:text-text",
      )}
    >
      <Icon className="size-4" />
      {label}
    </span>
  );
}
