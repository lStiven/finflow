/** How far an element has to be pushed back so it appears not to have moved. */
export type Point = { x: number; y: number };

export function flipDelta(before: Point, after: Point): Point | null {
  const x = before.x - after.x;
  const y = before.y - after.y;
  // Sub-pixel drift is layout rounding, not a move worth explaining.
  return Math.abs(x) < 1 && Math.abs(y) < 1 ? null : { x, y };
}
