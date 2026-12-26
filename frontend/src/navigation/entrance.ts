/** How a screen comes in, given the one it replaces. */
export type Entrance = "rise" | "step-in-forward" | "step-in-back";

const segments = (pathname: string) => pathname.split("/").filter(Boolean);

/**
 * Sideways says «deeper» or «back», so it is kept for moving inside one
 * section. Between sections there is no left or right to claim.
 */
export function entrance(from: string, to: string): Entrance {
  const before = segments(from);
  const after = segments(to);

  if (before[0] !== after[0] || before.length === after.length) return "rise";
  return after.length > before.length ? "step-in-forward" : "step-in-back";
}
