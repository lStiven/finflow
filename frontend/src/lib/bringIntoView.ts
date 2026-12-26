/**
 * Scrolls something into view by where it is going, not by where a slide is still
 * showing it: `scrollIntoView` believes the transform and stays put.
 */
export function bringIntoView(row: HTMLElement, reduced: boolean): void {
  let top = 0;
  for (
    let at: HTMLElement | null = row;
    at;
    at = at.offsetParent instanceof HTMLElement ? at.offsetParent : null
  ) {
    top += at.offsetTop;
  }
  // The navigation bar covers the bottom of a phone.
  const room = window.innerHeight - 160;
  if (top >= window.scrollY + 80 && top <= window.scrollY + room) return;
  window.scrollTo({
    top: Math.max(0, top - window.innerHeight / 3),
    behavior: reduced ? "auto" : "smooth",
  });
}
