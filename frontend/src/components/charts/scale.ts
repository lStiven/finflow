/** Tops a reader can halve in their head. */
const STEPS = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

/** The first round figure over a value, so the axis says «4 M» and not «3,96 M». */
export function roundTop(highest: number): number {
  if (!Number.isFinite(highest) || highest <= 0) return 1;
  const unit = 10 ** Math.floor(Math.log10(highest));
  // Two hundredths of air, so a line at the top is not cut in half.
  return (STEPS.find((step) => step * unit >= highest * 1.02) ?? 12) * unit;
}

/** A tick: rounded hard, because it labels a line and not a figure. */
export function compactAmount(value: number): string {
  if (value <= 0) return "0";
  return new Intl.NumberFormat("es-CO", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}
