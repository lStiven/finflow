import { Loader2 } from "lucide-react";
import { useId } from "react";
import { cn } from "@/lib/cn";

/**
 * Something that is on or off, with the whole row to press.
 *
 * It moves when the answer arrives, not when it is pressed: until then it
 * says it is saving, so what it shows is always what the server has.
 */
export function SwitchRow({
  title,
  hint,
  on,
  busy,
  disabled = false,
  onChange,
}: {
  title: string;
  hint: string;
  on: boolean;
  busy: boolean;
  /** While something else is being saved. */
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-busy={busy}
      aria-disabled={disabled || busy || undefined}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-hint`}
      onClick={() => {
        if (!disabled && !busy) onChange(!on);
      }}
      className="press press-wide flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border border-line bg-ink p-3.5 text-left hover:border-accent/30"
    >
      <span className="min-w-0">
        <span id={`${id}-title`} className="block font-medium text-sm">
          {title}
        </span>
        <span id={`${id}-hint`} className="mt-0.5 block text-faint text-xs">
          {hint}
        </span>
      </span>
      <span
        aria-hidden
        className={cn(
          "relative h-6 w-11 shrink-0 rounded-full border transition-colors",
          on ? "border-accent bg-accent-solid" : "border-faint bg-surface",
        )}
      >
        <span
          className={cn(
            "tab-indicator absolute top-0.5 left-0.5 grid size-4.5 place-items-center rounded-full",
            on ? "translate-x-5 bg-accent-ink" : "bg-muted",
          )}
        >
          {busy ? (
            <Loader2
              className={cn("size-3 animate-spin", on ? "text-accent" : "text-ink")}
            />
          ) : null}
        </span>
      </span>
    </button>
  );
}
