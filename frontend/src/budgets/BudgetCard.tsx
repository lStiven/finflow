import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, Pencil, Trash2 } from "lucide-react";
import { type CSSProperties, useRef, useState } from "react";
import { type BudgetProgress, useForgetBudget } from "@/api/queries";
import { lookOf } from "@/bills/look";
import { TONES } from "@/budgets/CapsTally";
import {
  monthLabel,
  movementsSearch,
  scopeLabel,
  statusLine,
  usedShare,
  warningMark,
} from "@/budgets/progress";
import { Money } from "@/components/Money";
import { Question } from "@/components/ui/AskFirst";
import { Card } from "@/components/ui/Card";
import { Failure } from "@/components/ui/Failure";
import { HoldButton } from "@/components/ui/HoldButton";
import { Working } from "@/components/ui/Working";
import { cn } from "@/lib/cn";

/** The state of its own save, said on the card it changed. */
export type Saved = { id: string; isNew: boolean; count: number };

/**
 * One cap: what it watches, how much of it is used, and what is left.
 *
 * The notch on the track is the point its owner chose to be warned at. Without
 * it the bar turns amber for no visible reason, which reads as the app deciding
 * for them.
 *
 * A cap whose categories have all been deleted is not hidden: it is the record
 * of a decision, and hiding it would leave a row nothing could reach.
 */
export function BudgetCard({
  budget,
  labels,
  month,
  saved,
  onEdit,
  onRemoved,
}: {
  budget: BudgetProgress;
  labels: Record<string, string>;
  month: string;
  saved: Saved | null;
  onEdit: () => void;
  onRemoved: () => void;
}) {
  const forget = useForgetBudget();
  const bin = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false);
  const tone = TONES[budget.state];
  const look = lookOf({
    // The slug is a category value, so the one table of drawings answers.
    category: budget.icon || budget.scope.categories[0] || null,
    direction: "outgoing",
  });
  const behind = movementsSearch(budget, month);
  const subtitle = subtitleOf(budget, labels, month);
  const remove = () => forget.mutateAsync(budget.id).then(onRemoved);

  return (
    <Card
      lift={false}
      data-budget={budget.name}
      className={cn("relative px-4 py-3 sm:px-5", !budget.retired && tone.ring)}
    >
      {saved ? (
        <span
          key={saved.count}
          aria-hidden
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-card"
        >
          <span className="arrived absolute inset-0" />
        </span>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_auto] sm:gap-x-6">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden
            className={cn(
              "grid size-9 shrink-0 place-items-center rounded-xl",
              budget.retired ? "bg-surface-raised text-faint" : look.badge,
            )}
          >
            <look.icon className="size-4" />
          </span>
          <div className="min-w-0">
            <h3
              tabIndex={-1}
              data-focus
              title={budget.name}
              className="truncate font-medium text-sm focus:outline-none"
            >
              {budget.name}
            </h3>
            {subtitle ? (
              <p className="truncate text-faint text-xs" title={subtitle}>
                {subtitle}
              </p>
            ) : null}
          </div>
        </div>

        <div className="col-span-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1">
          {budget.retired ? (
            <p className="py-2 text-muted text-xs leading-relaxed">
              {budget.scope.categories.length === 1
                ? "Esa categoría ya no existe, así que nada va a contar contra este tope."
                : "Ninguna de sus categorías existe ya, así que nada va a contar contra este tope."}
            </p>
          ) : (
            <>
              <p className="flex items-baseline justify-between gap-2 pt-1 text-faint text-xs">
                <Money amount={budget.spent} currency={budget.currency} size="sm" />
                <span>
                  de{" "}
                  <Money
                    amount={budget.limit}
                    currency={budget.currency}
                    size="sm"
                    className="text-muted text-sm"
                  />
                </span>
              </p>

              <div
                role="presentation"
                className="relative mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-raised"
              >
                <div
                  className={cn("share-bar h-full rounded-full", tone.bar)}
                  style={{ "--share": usedShare(budget) } as CSSProperties}
                />
                <span
                  className="absolute inset-y-0 w-px bg-text/25"
                  style={{ left: `${Math.round(warningMark(budget) * 100)}%` }}
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <p className={cn("min-w-0 py-2 text-xs", tone.text)}>
                  {statusLine(budget)}
                </p>
                {behind ? (
                  <Link
                    to="/transacciones"
                    search={behind}
                    className="press inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg text-cyan text-xs hover:text-text"
                  >
                    Ver movimientos
                    <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                ) : null}
              </div>

              {budget.missing.length > 0 ? (
                <p className="pb-2 text-warn text-xs leading-relaxed">
                  {budget.missing.length === 1
                    ? "Una de sus categorías ya no existe."
                    : `${budget.missing.length} de sus categorías ya no existen.`}{" "}
                  El tope sigue contando las demás.
                </p>
              ) : null}
            </>
          )}
        </div>

        <div className="col-start-2 row-start-1 -mr-2 flex shrink-0 gap-0.5 sm:col-start-3">
          <button
            type="button"
            onClick={onEdit}
            aria-haspopup="dialog"
            aria-label={`Cambiar ${budget.name}`}
            title="Cambiar"
            className="press grid size-11 place-items-center rounded-lg text-muted hover:bg-surface-raised hover:text-text"
          >
            <Pencil className="size-4" aria-hidden />
          </button>
          <div ref={bin}>
            <HoldButton
              aria-label={`Quitar ${budget.name}`}
              disabled={forget.isPending}
              onHold={() => {
                // A failure is on screen already, through `forget.error`.
                remove().catch(() => {});
              }}
              onTap={() => {
                forget.reset();
                setAsking(true);
              }}
              className="size-11 rounded-lg border-transparent bg-transparent p-0 text-faint hover:text-outgoing"
            >
              {forget.isPending ? (
                <Working className="size-4" />
              ) : (
                <Trash2 className="size-4" aria-hidden />
              )}
            </HoldButton>
          </div>
        </div>
      </div>

      {saved ? (
        <p className="swap-in flex items-center gap-1.5 pb-1 text-incoming text-xs">
          <Check className="size-3.5" aria-hidden />
          {saved.isNew ? "Tope puesto" : "Tope guardado"}
        </p>
      ) : null}

      <Question
        asking={asking}
        onDone={(answered) => {
          setAsking(false);
          if (!answered) bin.current?.querySelector("button")?.focus();
        }}
        question={`¿Quitar el tope de «${budget.name}»?`}
        yes="Sí, quitar"
        working="Quitando…"
        onYes={remove}
      >
        <p>No borra ningún movimiento: solo deja de avisarte.</p>
      </Question>
      {/* The question says why it failed; holding has nowhere else to say it. */}
      {asking ? null : <Failure error={forget.error} />}
    </Card>
  );
}

/**
 * What it watches, and for how long.
 *
 * The scope is dropped when it only repeats the name. «Solo este mes» never is:
 * nothing else on the card says it.
 */
function subtitleOf(
  budget: BudgetProgress,
  labels: Record<string, string>,
  month: string,
): string {
  const scope = scopeLabel(budget.scope, labels);
  const parts = scope.toLowerCase() === budget.name.trim().toLowerCase() ? [] : [scope];

  if (!budget.recurring) parts.push(`solo ${monthLabel(month)}`);

  return parts.join(" · ");
}
