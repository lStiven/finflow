import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/cn";

type Option<T extends string> = { value: T; label: ReactNode };

type Props<T extends string> = {
  label: string;
  value: T;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
  className?: string;
  /** Tab buttons keep their own height; `compact` is the desktop one. */
  compact?: boolean;
};

/**
 * Where the indicator sits for tab `index` of `count`: its width is a share of
 * the track and it moves by whole multiples of itself, so it needs no
 * measuring and only `transform` ever changes.
 */
export function indicatorStyle(index: number, count: number): CSSProperties {
  const safe = Math.max(index, 0);
  return {
    width: `calc((100% - 0.5rem) / ${count})`,
    transform: `translateX(${safe * 100}%)`,
    opacity: index < 0 ? 0 : 1,
  };
}

/**
 * Equal-width tabs with one highlight that slides to the chosen one. The
 * highlight only explains the change; the selected tab is also bold and
 * `aria-selected`, which is what survives reduced motion.
 */
export function Tabs<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
  compact = false,
}: Props<T>) {
  const index = options.findIndex((option) => option.value === value);

  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn(
        "relative grid auto-cols-fr grid-flow-col rounded-xl border border-line bg-surface p-1",
        className,
      )}
    >
      <span
        aria-hidden
        className="tab-indicator absolute inset-y-1 left-1 rounded-lg bg-accent-soft"
        style={indicatorStyle(index, options.length)}
      />
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              "relative min-h-11 rounded-lg px-3.5 text-sm transition-colors",
              compact && "sm:min-h-9",
              selected ? "font-medium text-text" : "text-muted hover:text-text",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
