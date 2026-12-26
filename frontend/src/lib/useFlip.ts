import { type RefObject, useLayoutEffect, useRef } from "react";
import { flipDelta, type Point } from "@/lib/flip";
import { useReducedMotion } from "@/lib/useReducedMotion";

const DURATION_MS = 300;
const EASING = "cubic-bezier(0.16, 1, 0.3, 1)";

/** How far an in-flight animation is currently holding an element from home. */
function offsetOf(element: Element): Point {
  const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
  return { x: matrix.m41, y: matrix.m42 };
}

/** Where an element's layout puts it on the page, animation set aside. */
function layoutPoint(element: Element, offset: Point): Point {
  const box = element.getBoundingClientRect();
  return {
    x: box.left + window.scrollX - offset.x,
    y: box.top + window.scrollY - offset.y,
  };
}

/**
 * Makes the children marked `data-flip="<key>"` slide to their new place when
 * `trigger` changes, instead of jumping.
 *
 * Only `transform` is animated, and from where each element is *seen* to be:
 * its previous layout position plus whatever an unfinished slide still holds
 * it away by. Reordering again mid-way therefore carries on from the current
 * position and never snaps. Rows that were not there before, and any commit
 * with the same `trigger`, are left alone. With reduced motion nothing slides:
 * the order changes and that is all the information there is.
 */
export function useFlip(container: RefObject<HTMLElement | null>, trigger: unknown) {
  const reduced = useReducedMotion();
  const seen = useRef<{ trigger: unknown; layout: Map<string, Point> } | null>(null);

  // Every commit: layout is final, nothing painted yet.
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const previous = seen.current;
    const animate = previous !== null && previous.trigger !== trigger && !reduced;
    const layout = new Map<string, Point>();

    for (const element of root.querySelectorAll<HTMLElement>("[data-flip]")) {
      const key = element.dataset.flip ?? "";
      const offset = offsetOf(element);
      const now = layoutPoint(element, offset);
      layout.set(key, now);

      const was = previous?.layout.get(key);
      if (!animate || !was) continue;
      const delta = flipDelta(
        { x: was.x + offset.x, y: was.y + offset.y },
        {
          x: now.x + offset.x,
          y: now.y + offset.y,
        },
      );
      if (!delta) continue;
      for (const running of element.getAnimations()) running.cancel();
      element.animate(
        [
          { transform: `translate(${delta.x + offset.x}px, ${delta.y + offset.y}px)` },
          { transform: "none" },
        ],
        { duration: DURATION_MS, easing: EASING },
      );
    }

    seen.current = { trigger, layout };
  });
}
