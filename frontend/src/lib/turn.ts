/** Which page of which list is on screen, and which side it came in from. */
export type Turn = {
  filters: string;
  page: number;
  /** Pages turned so far. Each one is a new list, and enters as one. */
  count: number;
  from: "" | "forward" | "back";
};

/**
 * Turning a page is a movement with a side; filtering is not.
 *
 * A filter goes back to the first page, and from page three that would read as
 * walking backwards. It keeps the same list instead, whose rows slide to their
 * new place.
 */
export function turned(was: Turn, filters: string, page: number): Turn {
  if (was.filters !== filters) return { filters, page, count: was.count, from: "" };
  if (was.page === page) return was;

  return {
    filters,
    page,
    count: was.count + 1,
    from: page > was.page ? "forward" : "back",
  };
}
