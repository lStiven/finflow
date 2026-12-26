import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { flipDelta, type Point } from "@/lib/flip";
import { useReducedMotion } from "@/lib/useReducedMotion";

type Options = { duration?: number; easing?: string };

/** How far an in-flight animation is currently holding an element from home. */
function offsetOf(element: Element): Point {
  const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
  return { x: matrix.m41, y: matrix.m42 };
}

/**
 * Where an element's layout puts it inside the container, animation set aside.
 *
 * Against the container and not the page: an overlay takes the body out of flow
 * while it is open (`useScrollLock`), and page coordinates taken on either side
 * of that differ by however far down somebody was.
 */
function layoutPoint(element: Element, root: Element, offset: Point): Point {
  const box = element.getBoundingClientRect();
  const origin = root.getBoundingClientRect();
  return {
    x: box.left - origin.left - offset.x,
    y: box.top - origin.top - offset.y,
  };
}

function layoutOf(root: Element): Map<string, Point> {
  const layout = new Map<string, Point>();
  for (const element of root.querySelectorAll<HTMLElement>("[data-flip]")) {
    layout.set(
      element.dataset.flip ?? "",
      layoutPoint(element, root, offsetOf(element)),
    );
  }
  return layout;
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
export function useFlip(
  container: RefObject<HTMLElement | null>,
  trigger: unknown,
  { duration = 300, easing = "cubic-bezier(0.16, 1, 0.3, 1)" }: Options = {},
) {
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
      const now = layoutPoint(element, root, offset);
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
        { duration, easing },
      );
    }

    seen.current = { trigger, layout };
  });

  // A panel opening inside moves the rest without a commit here, and the next
  // slide has to start from where things are by then.
  useEffect(() => {
    const root = container.current;
    if (!root) return;
    const observer = new ResizeObserver(() => {
      if (seen.current) seen.current.layout = layoutOf(root);
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [container]);
}
