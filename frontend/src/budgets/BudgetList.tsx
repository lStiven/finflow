import { useEffect, useMemo, useRef, useState } from "react";
import type { BudgetProgress } from "@/api/queries";
import { BudgetCard, type Saved } from "@/budgets/BudgetCard";
import { byUrgency } from "@/budgets/progress";
import { Collapse } from "@/components/ui/Collapse";
import { bringIntoView } from "@/lib/bringIntoView";
import { useFlip } from "@/lib/useFlip";
import { useLeaving } from "@/lib/useLeaving";
import { useReducedMotion } from "@/lib/useReducedMotion";

const SLIDE = { duration: 360, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" };
const idOf = (budget: BudgetProgress) => budget.id;

/**
 * A month's caps, the ones that need a look first.
 *
 * One column of the same width: a grid left the last one alone beside a hole,
 * and the bars could not be compared with each other.
 */
export function BudgetList({
  budgets,
  labels,
  month,
  saved,
  onEdit,
  onRemoved,
}: {
  budgets: readonly BudgetProgress[];
  labels: Record<string, string>;
  month: string;
  saved: Saved | null;
  onEdit: (budget: BudgetProgress) => void;
  onRemoved: (budget: BudgetProgress) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const reduced = useReducedMotion();
  const sorted = useMemo(() => byUrgency(budgets), [budgets]);
  const rows = useLeaving(sorted, idOf);
  const [follow, setFollow] = useState<{ id: string } | null>(null);
  useFlip(list, sorted.map(idOf).join("|"), SLIDE);

  const cardOf = (id: string) =>
    list.current?.querySelector<HTMLElement>(`[data-flip="${CSS.escape(id)}"]`);

  // After the sheet has given the page back its scroll and the focus back to
  // what opened it. A new cap takes the focus: that button did not make it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per save
  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => {
      const card = cardOf(saved.id);
      if (!card) return;
      if (saved.isNew) {
        card.querySelector<HTMLElement>("[data-focus]")?.focus({ preventScroll: true });
      }
      bringIntoView(card, reduced);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [saved]);

  // The one that was pressed is gone; the focus goes to the next.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per removal
  useEffect(() => {
    if (!follow) return;
    cardOf(follow.id)
      ?.querySelector<HTMLElement>("[data-focus]")
      ?.focus({ preventScroll: true });
  }, [follow]);

  return (
    <ul ref={list} className="flex flex-col">
      {rows.map(({ item, leaving }, index) => (
        <li key={item.id} data-flip={item.id}>
          <Collapse open={!leaving}>
            <div className="pb-3">
              <BudgetCard
                budget={item}
                labels={labels}
                month={month}
                saved={saved?.id === item.id ? saved : null}
                onEdit={() => onEdit(item)}
                onRemoved={() => {
                  const next = rows[index + 1] ?? rows[index - 1];
                  if (next) setFollow({ id: next.item.id });
                  onRemoved(item);
                }}
              />
            </div>
          </Collapse>
        </li>
      ))}
    </ul>
  );
}
