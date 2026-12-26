import { type MouseEvent, type PointerEvent, type RefObject, useRef } from "react";
import { readDrag, type SwipeSide, swipeOffset, swipeOutcome } from "@/lib/swipe";

/** The strip a phone keeps for its own «back» gesture. */
const EDGE = 24;

/**
 * Swiping a row with a finger, written straight onto the element so that
 * following it costs no render.
 *
 * Touch only, and a shortcut only: whatever it does has a button as well. The
 * row carries `data-swiping` while it is held and `data-side` for the way it is
 * going, which is what the hint behind it is drawn from.
 */
export function useSwipe(
  row: RefObject<HTMLElement | null>,
  onSwipe: (side: SwipeSide) => void,
  enabled: boolean,
) {
  const start = useRef<{ x: number; y: number; swiping: boolean } | null>(null);
  const swiped = useRef(false);

  function release() {
    start.current = null;
    const element = row.current;
    if (!element) return;
    element.dataset.swiping = "false";
    element.style.transform = "";
  }

  if (!enabled) return {};

  return {
    onPointerDown(event: PointerEvent) {
      swiped.current = false;
      if (event.pointerType !== "touch" || event.clientX < EDGE) return;
      start.current = { x: event.clientX, y: event.clientY, swiping: false };
    },
    onPointerMove(event: PointerEvent) {
      const from = start.current;
      const element = row.current;
      if (!from || !element) return;
      const dx = event.clientX - from.x;

      if (!from.swiping) {
        const reading = readDrag(dx, event.clientY - from.y);
        if (reading === "scroll") start.current = null;
        if (reading !== "swipe") return;
        from.swiping = true;
        swiped.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
      }

      element.dataset.swiping = "true";
      element.dataset.side = dx > 0 ? "right" : "left";
      element.dataset.ready = String(swipeOutcome(dx) !== null);
      element.style.transform = `translateX(${swipeOffset(dx)}px)`;
    },
    onPointerUp(event: PointerEvent) {
      const from = start.current;
      release();
      const side = from?.swiping ? swipeOutcome(event.clientX - from.x) : null;
      if (side) onSwipe(side);
    },
    onPointerCancel: release,
    // The finger lifts over a button, and that is not a press of it.
    onClickCapture(event: MouseEvent) {
      if (!swiped.current) return;
      swiped.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
