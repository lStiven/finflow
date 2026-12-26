/**
 * Which colour a category wears: always the same one, on every screen.
 *
 * It follows the category and never its place in a ranking. Handed out by
 * rank, Salud was blue in «Este mes» and the grey of the remainder in
 * «6 meses», and a reader who had learnt the first read the second wrong.
 *
 * Seven hues are what stay apart on this ground, neighbours included, under
 * colour-blind vision; there are fifteen categories. So the ones people take
 * for a pair share a hue and the second is hatched — Transporte and
 * Combustible, Entretenimiento and Suscripciones — instead of inventing an
 * eighth hue nobody could tell from its neighbour. No pair of colours is ever
 * the only thing that tells two categories apart: the name and the amount are
 * always written beside the mark.
 *
 * Whole class names, because Tailwind scans the source for them and one built
 * at runtime is never generated.
 */

const TONES: Record<string, string> = {
  groceries: "bg-chart-green",
  restaurants: "bg-chart-orange",
  transport: "bg-chart-blue",
  fuel: "bg-chart-blue hatched",
  utilities: "bg-chart-teal",
  fees: "bg-chart-teal hatched",
  shopping: "bg-chart-violet",
  travel: "bg-chart-violet hatched",
  health: "bg-chart-pink",
  education: "bg-chart-pink hatched",
  entertainment: "bg-chart-ochre",
  subscriptions: "bg-chart-ochre hatched",
  other: "bg-chart-other",
  income: "bg-chart-other hatched",
  transfers: "bg-chart-other hatched",
  uncategorized: "bg-chart-none dotted",
};

/** For a category somebody wrote: the same hues, dotted, so none is taken for a shipped one. */
const OWN_TONES = [
  "bg-chart-green dotted",
  "bg-chart-orange dotted",
  "bg-chart-blue dotted",
  "bg-chart-teal dotted",
  "bg-chart-violet dotted",
  "bg-chart-pink dotted",
  "bg-chart-ochre dotted",
] as const;

/** Spending no merchant owns yet. */
export const UNPLACED_FILL = "bg-chart-none";

/** Several categories folded into one mark: the absence of an identity. */
export const REMAINDER_FILL = "bg-chart-none hatched";

/** A series that is not a category: the plain colour of spending. */
export const SPENDING_FILL = "bg-accent";

/** The fill of one category, by its value; null is spending with no merchant. */
export function categoryTone(category: string | null): string {
  if (category === null) return UNPLACED_FILL;
  return TONES[category] ?? OWN_TONES[slotOf(category)] ?? UNPLACED_FILL;
}

/** Stable across sessions and devices: it reads the name and nothing else. */
function slotOf(name: string): number {
  let hash = 0;
  for (const letter of name) hash = (hash * 31 + (letter.codePointAt(0) ?? 0)) >>> 0;
  return hash % OWN_TONES.length;
}

/** The same hue for a line, which takes a colour and not a class; null is all spending. */
export function categoryColor(category: string | null): string {
  return category === null ? "var(--color-accent)" : toneColor(categoryTone(category));
}

/** The hue inside a fill, for what is drawn and not filled by a class. */
export function toneColor(tone: string): string {
  const hue = /bg-(chart-[a-z]+)/.exec(tone)?.[1];
  return `var(--color-${hue ?? "accent"})`;
}
