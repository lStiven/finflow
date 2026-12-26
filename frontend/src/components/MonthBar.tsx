import { ChevronLeft, ChevronRight } from "lucide-react";
import { monthLabel, shiftMonth } from "@/budgets/progress";
import { cn } from "@/lib/cn";

/**
 * Which month is on screen, and the two arrows that change it.
 *
 * As tall as `Tabs`, so the two can share a line.
 */
export function MonthBar({
  month,
  label = monthLabel(month),
  onChange,
  className,
}: {
  month: string;
  label?: string;
  onChange: (month: string) => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 rounded-xl border border-line bg-surface p-1",
        className,
      )}
    >
      <StepButton
        label="Mes anterior"
        icon={ChevronLeft}
        onClick={() => onChange(shiftMonth(month, -1))}
      />
      <span
        aria-live="polite"
        className="min-w-0 truncate text-center font-medium text-sm first-letter:uppercase"
      >
        {label}
      </span>
      <StepButton
        label="Mes siguiente"
        icon={ChevronRight}
        onClick={() => onChange(shiftMonth(month, 1))}
      />
    </div>
  );
}

function StepButton({
  label,
  icon: Icon,
  onClick,
}: {
  label: string;
  icon: typeof ChevronLeft;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="press grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-raised hover:text-text"
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}
