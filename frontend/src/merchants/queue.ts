/**
 * Why a list of merchants has no rows.
 *
 * «Todo revisado» is only true when nothing is left anywhere: the last row of
 * page two, or a search that finds nothing, leaves the same empty list behind.
 */
export type Nothing = "reviewed" | "page" | "filters";

export function whyEmpty({
  inQueue,
  left,
  total,
}: {
  inQueue: boolean;
  /** How many wait to be reviewed, whatever the filters are. */
  left: number;
  /** How many match the filters, on whichever page they are. */
  total: number;
}): Nothing {
  if (total > 0) return "page";
  return inQueue && left === 0 ? "reviewed" : "filters";
}
