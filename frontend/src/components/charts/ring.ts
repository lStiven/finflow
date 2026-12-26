/** The geometry of a ring, in a box of 100 by 100. */

const CENTER = 50;
const TURN = Math.PI * 2;

export type Arc = { from: number; to: number };

/** Where each share starts and ends, in turns, clockwise from the top. */
export function arcsOf(values: readonly number[]): Arc[] {
  const total = values.reduce((sum, value) => sum + Math.max(0, value), 0) || 1;
  let at = 0;
  return values.map((value) => {
    const from = at;
    at += Math.max(0, value) / total;
    return { from, to: at };
  });
}

/**
 * One slice as a path. The gap is the same width all along and not the same
 * angle, or it would be a wedge; a slice thinner than the gap keeps a sliver.
 */
export function slicePath(
  { from, to }: Arc,
  { outer, inner, gap }: { outer: number; inner: number; gap: number },
): string {
  const edge = (radius: number) => {
    const inset = gap / 2 / radius / TURN;
    const half = (to - from) / 2;
    const cut = Math.min(inset, half * 0.8);
    return [from + cut, to - cut] as const;
  };
  const point = (radius: number, turn: number) => {
    const angle = turn * TURN - Math.PI / 2;
    return `${(CENTER + radius * Math.cos(angle)).toFixed(3)} ${(CENTER + radius * Math.sin(angle)).toFixed(3)}`;
  };
  const [outerFrom, outerTo] = edge(outer);
  const [innerFrom, innerTo] = edge(inner);
  const large = to - from > 0.5 ? 1 : 0;

  return [
    `M${point(outer, outerFrom)}`,
    `A${outer} ${outer} 0 ${large} 1 ${point(outer, outerTo)}`,
    `L${point(inner, innerTo)}`,
    `A${inner} ${inner} 0 ${large} 0 ${point(inner, innerFrom)}`,
    "Z",
  ].join(" ");
}
