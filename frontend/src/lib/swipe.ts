/** Which way a finger settled, once it is clear it is not scrolling. */
export type SwipeSide = "left" | "right";

/** How far it has to travel before letting go means something. */
export const SWIPE_COMMIT = 72;
/** How far before it counts as a swipe at all, and not as a tap. */
const SLOP = 10;

/**
 * Whether a drag is a swipe, a scroll, or not decided yet.
 *
 * Mostly sideways wins, and a tie goes to scrolling: losing a swipe costs one
 * more try, and stealing a scroll makes the list feel stuck.
 */
export function readDrag(dx: number, dy: number): "swipe" | "scroll" | null {
  if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return null;

  return Math.abs(dx) > Math.abs(dy) * 1.4 ? "swipe" : "scroll";
}

/** What letting go here does. Short of the mark, nothing: the row goes back. */
export function swipeOutcome(dx: number): SwipeSide | null {
  if (Math.abs(dx) < SWIPE_COMMIT) return null;

  return dx > 0 ? "right" : "left";
}

/** Where the row sits under the finger: past the mark it resists. */
export function swipeOffset(dx: number): number {
  const over = Math.abs(dx) - SWIPE_COMMIT;

  return over <= 0 ? dx : Math.sign(dx) * (SWIPE_COMMIT + over * 0.25);
}
