import type { CSSProperties } from "react";
import { cn } from "@/lib/cn";

/**
 * Something is being done: three bars rising and falling, like the charts here
 * do, in place of a wheel. The words beside it say what.
 */
export function Working({ className = "size-4" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-end justify-center gap-[12%]",
        className,
      )}
    >
      {[0, 1, 2].map((bar) => (
        <span
          key={bar}
          className="working-bar h-4/5 w-1/5 rounded-full bg-current"
          style={{ "--bar": bar } as CSSProperties}
        />
      ))}
    </span>
  );
}
