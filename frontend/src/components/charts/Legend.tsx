import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type LegendEntry = {
  key: string;
  label: string;
  mark: ReactNode;
  /** The series the chart is about: drawn whatever is hidden. */
  always?: boolean;
  /** A reference that is always drawn: named here, not switchable. */
  fixed?: boolean;
};

/**
 * Identity, said in words as well as in colour — and the switch of each series.
 *
 * The last one drawn cannot be switched off: an empty chart explains nothing.
 */
export function Legend({
  entries,
  hidden = [],
  onToggle,
}: {
  entries: readonly LegendEntry[];
  hidden?: readonly string[];
  onToggle: (hidden: string[]) => void;
}) {
  const series = entries.filter((entry) => !entry.fixed && !entry.always);
  const shown = series.filter((entry) => !hidden.includes(entry.key));
  // A series that is always drawn already keeps the chart from being empty.
  const guarded = !entries.some((entry) => entry.always);

  return (
    <ul className="-mx-2 flex flex-wrap items-center">
      {entries.map((entry) => {
        const off = hidden.includes(entry.key);
        const last = guarded && !off && shown.length === 1;
        const face = (
          <>
            <span
              aria-hidden
              className={cn("transition-opacity duration-150", off && "opacity-30")}
            >
              {entry.mark}
            </span>
            {entry.label}
          </>
        );
        const shell = "flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm";

        return (
          <li key={entry.key}>
            {entry.fixed || entry.always ? (
              <span className={cn(shell, "text-muted")}>{face}</span>
            ) : (
              <button
                type="button"
                aria-pressed={!off}
                disabled={last}
                onClick={() =>
                  onToggle(
                    off
                      ? hidden.filter((key) => key !== entry.key)
                      : [...hidden, entry.key],
                  )
                }
                className={cn(
                  shell,
                  "press hover:text-text disabled:cursor-default",
                  off ? "text-faint line-through" : "text-muted",
                )}
              >
                {face}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** A line's mark; dashed for what is held up as a reference. */
export function LineMark({
  color,
  dashed = false,
}: {
  color: string;
  dashed?: boolean;
}) {
  return (
    <svg viewBox="0 0 18 4" className="h-1 w-[18px]" aria-hidden="true">
      <line
        x1="0"
        x2="18"
        y1="2"
        y2="2"
        stroke={color}
        strokeWidth="2.5"
        strokeDasharray={dashed ? "5 3" : undefined}
      />
    </svg>
  );
}

/** An area's mark, in the same fill it has in the chart. */
export function FillMark({ tone }: { tone: string }) {
  return <span className={cn("block size-2.5 rounded-sm", tone)} />;
}
