import { useMemo } from "react";
import { cn } from "@/lib/cn";
import { qrCode } from "@/lib/qr";

/** The light border a reader needs around it, in modules. */
const QUIET = 4;

/**
 * Something for a phone's camera, drawn in this page and sent nowhere.
 *
 * Dark on white in either theme: plenty of readers do not see an inverted one.
 */
export function QrCode({
  value,
  label,
  className,
}: {
  value: string;
  /** What it opens, for whoever cannot see it. */
  label: string;
  className?: string;
}) {
  const modules = useMemo(() => qrCode(value), [value]);
  if (!modules) return null;

  const size = modules.length + 2 * QUIET;
  const dark = modules
    .flatMap((row, y) =>
      row.map((on, x) => (on ? `M${x + QUIET} ${y + QUIET}h1v1h-1z` : "")),
    )
    .join("");

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className={cn("rounded-lg bg-white", className)}
    >
      <path d={dark} fill="black" />
    </svg>
  );
}
