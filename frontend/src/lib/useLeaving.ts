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
 * and `keyOf` for good. `within` names what is being listed: under another
 * filter nothing has left, it is a different question.
 */
export function useLeaving<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  within = "",
): readonly Row<T>[] {
  const reduced = useReducedMotion();
  const fresh = () => items.map((item) => ({ item, leaving: false }));
  const [state, setState] = useState<{
    items: readonly T[];
    within: string;
    rows: Row<T>[];
  }>(() => ({ items, within, rows: fresh() }));

  let { rows } = state;
  if (state.items !== items) {
    rows =
      reduced || state.within !== within ? fresh() : withLeavers(rows, items, keyOf);
    setState({ items, within, rows });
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
