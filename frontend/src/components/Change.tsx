import { Money } from "@/components/Money";
import { changeBetween } from "@/lib/change";
import { cn } from "@/lib/cn";
import { signOf } from "@/lib/money";

/**
 * The change against an earlier figure: the amount first, then its percentage
 * when there is one worth reading.
 *
 * One component for every screen that compares, so «Este mes» cannot say one
 * thing on Resumen and another on Reportes. Silent when there is nothing to
 * compare against, which is the normal state of a new account.
 */
export function Change({
  previous,
  current,
  currency,
  lowerIsBetter = false,
  percent = true,
  than,
  size = "xs",
}: {
  previous?: string | null;
  current: string;
  currency: string;
  lowerIsBetter?: boolean;
  /** Off where the row has no room for both: the amount is the one kept. */
  percent?: boolean;
  /** What it is compared with, «que en noviembre». */
  than?: string;
  /** `sm` under the one figure of a screen. */
  size?: "xs" | "sm";
}) {
  if (previous === undefined || previous === null) return null;
  const change = changeBetween(previous, current, currency);
  if (change === null) return null;

  // Nothing both times says nothing.
  if (change.sign === 0) {
    return signOf(current) === 0 ? null : (
      <span className={cn("text-faint", size === "sm" ? "text-sm" : "text-xs")}>
        Sin cambio
      </span>
    );
  }

  const good = lowerIsBetter ? change.sign < 0 : change.sign > 0;
  const tone = good ? "text-incoming" : "text-outgoing";
  const text = size === "sm" ? "text-sm" : "text-xs";
  return (
    <span className={cn("inline-flex flex-wrap items-baseline gap-x-1", text)}>
      <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
        <span aria-hidden className={tone}>
          {change.sign > 0 ? "↑" : "↓"}
        </span>
        <Money
          amount={change.amount}
          currency={currency}
          size="sm"
          tone={good ? "positive" : "negative"}
          className={text}
        />
        {percent && change.percent ? (
          <span className={cn("tabular", tone)}>({change.percent})</span>
        ) : null}
        <span className="text-faint">{change.sign > 0 ? "más" : "menos"}</span>
      </span>
      {than ? <span className="text-faint">{than}</span> : null}
    </span>
  );
}
