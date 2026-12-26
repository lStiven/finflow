import { useEffect, useState } from "react";
import { type Row, withLeavers } from "@/lib/leaving";
import { useReducedMotion } from "@/lib/useReducedMotion";

/** `--time-panel`, plus a frame: it has folded away before it is dropped. */
const LEAVE_MS = 380;

/**
 * A list whose rows are seen leaving instead of being gone all at once.
 *
 * Give each row a `Collapse open={!row.leaving}` and what is under it closes
 * the gap by itself. `items` must keep its identity while it is the same list,
 * and `keyOf` for good.
 */
export function useLeaving<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
): readonly Row<T>[] {
  const reduced = useReducedMotion();
  const fresh = () => items.map((item) => ({ item, leaving: false }));
  const [state, setState] = useState<{ items: readonly T[]; rows: Row<T>[] }>(() => ({
    items,
    rows: fresh(),
  }));

  let { rows } = state;
  if (state.items !== items) {
    rows = reduced ? fresh() : withLeavers(rows, items, keyOf);
    setState({ items, rows });
  }

  useEffect(() => {
    if (!rows.some((row) => row.leaving)) return;
    const timer = window.setTimeout(
      () =>
        setState((now) => ({
          ...now,
          rows: now.rows.filter((row) => !row.leaving),
        })),
      LEAVE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [rows]);

  return rows;
}
