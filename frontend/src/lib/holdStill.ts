/** Long enough for a slow answer; a hand on the page ends it before. */
const HOLD_MS = 3_000;
const TAKEN_OVER = ["wheel", "touchmove", "keydown", "pointerdown"] as const;

/**
 * Keeps what was just touched where it was while the screen changes around it.
 *
 * Tapping a category deep in a page changes the height of what is above it.
 * Some browsers correct the scroll for that on their own and Safari does not,
 * so the list slid from under the finger that had just tapped it.
 */
export function holdStill(element: Element | null): void {
  if (!element) return;
  const top = element.getBoundingClientRect().top;

  const observer = new ResizeObserver(() => {
    if (!element.isConnected) return stop();
    const moved = element.getBoundingClientRect().top - top;
    if (Math.abs(moved) > 1) window.scrollBy({ top: moved, behavior: "instant" });
  });
  const stop = () => {
    observer.disconnect();
    window.clearTimeout(timer);
    for (const event of TAKEN_OVER) window.removeEventListener(event, stop);
  };
  const timer = window.setTimeout(stop, HOLD_MS);
  observer.observe(document.body);
  for (const event of TAKEN_OVER) {
    window.addEventListener(event, stop, { passive: true });
  }
}
