/**
 * A figure whose digits roll into place once, on arrival, and again whenever
 * the amount changes.
 *
 * Money stays the decimal string the API sent: the text is formatted by the
 * same `formatMoney` as everywhere else and then read character by character.
 * Each digit is a column of 0-9 shifted with a CSS transition, so there is no
 * JavaScript number between the API and the screen — nothing here can lose a
 * cent. Assistive technology gets the final text at once; the columns are
 * decoration. Under reduced motion each column simply sits on its digit.
 */

import { useEffect, useState } from "react";
import { sizes, tones } from "@/components/Money";
import { cn } from "@/lib/cn";
import { formatMoney, formatSignedMoney } from "@/lib/money";
import { useReducedMotion } from "@/lib/useReducedMotion";

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
const STAGGER_MS = 30;
const MAX_STAGGER_MS = 240;

type Props = {
  amount: string;
  /**
   * Where the digits start — a balance before a movement, so the figure is
   * seen to move from one to the other. Zero by default: a figure arriving.
   */
  from?: string;
  currency: string;
  signed?: boolean;
  tone?: "positive" | "negative" | "neutral" | "plain";
  size?: "lg" | "md" | "sm";
  className?: string;
};

export function CountUpMoney({
  amount,
  from = "0",
  currency,
  signed = false,
  tone = "plain",
  size = "md",
  className,
}: Props) {
  const reduced = useReducedMotion();
  const [armed, setArmed] = useState(false);

  // Two frames: the columns must paint at their starting digit before the
  // transition has anything to travel from.
  useEffect(() => {
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setArmed(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, []);

  const format = signed ? formatSignedMoney : formatMoney;
  const text = format(amount, currency);
  const endDigits = text.replace(/\D/g, "");
  const startDigits = format(from, currency)
    .replace(/\D/g, "")
    .padStart(endDigits.length, "0")
    .slice(-endDigits.length || undefined);
  const settled = reduced || armed;

  let digitIndex = 0;
  const parts = Array.from(text).map((char, position) => {
    if (!/\d/.test(char)) {
      return (
        // biome-ignore lint/suspicious/noArrayIndexKey: a character's place in the figure is its identity
        <span key={position} className="block h-[1lh] whitespace-pre">
          {char}
        </span>
      );
    }
    const index = digitIndex;
    digitIndex += 1;
    const shown = settled ? Number(char) : Number(startDigits[index] ?? char);
    const delay = Math.min(index * STAGGER_MS, MAX_STAGGER_MS);
    // No width of its own: tabular digits all measure the same, and `1ch` leaves
    // out the letter-spacing, which made the large figure overflow at 320 px.
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: a character's place in the figure is its identity
      <span key={position} className="block h-[1lh] overflow-hidden">
        <span
          className="digit-col"
          style={{ "--d": shown, "--delay": `${delay}ms` } as React.CSSProperties}
        >
          {DIGITS.map((digit) => (
            <span key={digit} className="block h-[1lh] text-center">
              {digit}
            </span>
          ))}
        </span>
      </span>
    );
  });

  return (
    <span
      className={cn(
        "tabular inline-flex whitespace-nowrap",
        tones[tone],
        sizes[size],
        className,
      )}
    >
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="inline-flex">
        {parts}
      </span>
    </span>
  );
}
