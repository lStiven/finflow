import { type RefObject, useEffect, useState } from "react";
import { type Turn, turned } from "@/lib/turn";

/**
 * Which page of a list is on screen and the side it came in from.
 *
 * Key the list by `count` and it enters as a new one, taking the focus: the
 * button that turned the page is a screen below what it brought.
 */
export function useTurn(
  filters: string,
  page: number,
  list: RefObject<HTMLElement | null>,
): Turn {
  const [turn, setTurn] = useState<Turn>({ filters, page, count: 0, from: "" });
  const next = turned(turn, filters, page);
  if (next !== turn) setTurn(next);

  useEffect(() => {
    if (turn.count > 0) list.current?.focus({ preventScroll: true });
  }, [turn.count, list]);

  return next;
}
