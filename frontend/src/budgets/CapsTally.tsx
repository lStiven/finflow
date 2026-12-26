import type { CSSProperties } from "react";
import type { BudgetState } from "@/api/queries";
import { tallyLine } from "@/budgets/progress";
import { cn } from "@/lib/cn";

/**
 * How each state is drawn. The only place these three colours are decided.
 *
 * Green, amber, red, and green really green, not the app's accent: that one is
 * magenta at hue 349 and `outgoing` is red at hue 8, which are the same colour
 * to anybody glancing at a bar.
 */
export const TONES: Record<BudgetState, { bar: string; text: string; ring: string }> = {
  ok: { bar: "bg-incoming/70", text: "text-muted", ring: "" },
  warning: { bar: "bg-warn", text: "text-warn", ring: "border-warn/30" },
  over: { bar: "bg-outgoing/80", text: "text-outgoing", ring: "border-outgoing/30" },
};

/**
 * How the caps are doing, counted and never added up.
 *
 * Two caps can watch the same spending, so their sum is a figure nobody spent:
 * it used to say 1.680.000 in a month of 900.000.
 */
export function CapsTally({ caps }: { caps: readonly BudgetState[] }) {
  return (
    <div className="flex flex-col gap-2.5">
      <p className="text-sm">{tallyLine(caps)}</p>
      {/* One piece per cap, in the order the words say them. */}
      <div aria-hidden className="flex gap-1">
        {caps.map((state, index) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: one piece per cap, told apart by nothing else
            key={index}
            className={cn("share-bar h-1.5 flex-1 rounded-full", TONES[state].bar)}
            style={{ "--share": 1 } as CSSProperties}
          />
        ))}
      </div>
    </div>
  );
}
