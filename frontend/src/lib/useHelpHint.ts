import { type RefObject, useEffect, useState } from "react";
import { countVisit, shouldDot, takeRing } from "@/lib/help";
import { useOnboarding } from "@/onboarding/useOnboarding";

/** Long enough for the screen to have settled, and for a glance not to count. */
const SETTLED_MS = 900;

/**
 * Whether anything has a better claim on the person's attention right now: a
 * dialog, something unfolded, a notification, a field being written in.
 */
function occupied(button: HTMLElement | null): boolean {
  if (document.hidden || !button) return true;

  const box = button.getBoundingClientRect();
  if (box.width === 0 || box.top < 0 || box.bottom > window.innerHeight) return true;
  if (
    document.querySelector(
      '[aria-modal="true"], [aria-expanded="true"], [data-sonner-toast]',
    )
  ) {
    return true;
  }
  return Boolean(
    document.activeElement?.matches("input, textarea, select, [contenteditable]"),
  );
}

/**
 * The hint that an explanation exists: a dot while it is unread, and one ring
 * the first time the screen is still. It points and never opens anything.
 *
 * No ring while the bank is unconnected: the notice asking for that is on every
 * screen, and two things asking at once is neither being asked.
 */
export function useHelpHint(
  userId: string,
  id: string | undefined,
  button: RefObject<HTMLElement | null>,
) {
  const { state } = useOnboarding();
  const connected = state?.complete === true;
  const [dot, setDot] = useState(
    () => id !== undefined && userId !== "" && shouldDot(userId, id),
  );
  const [ringing, setRinging] = useState(false);

  useEffect(() => {
    if (id === undefined || userId === "") return;
    const timer = window.setTimeout(() => countVisit(userId, id), SETTLED_MS);
    return () => window.clearTimeout(timer);
  }, [userId, id]);

  useEffect(() => {
    if (!dot || !connected || id === undefined) return;
    const timer = window.setInterval(() => {
      if (occupied(button.current)) return;
      window.clearInterval(timer);
      if (takeRing(userId, id)) setRinging(true);
    }, SETTLED_MS);
    return () => window.clearInterval(timer);
  }, [dot, connected, userId, id, button]);

  return {
    dot,
    ringing,
    settle: () => setRinging(false),
    clear: () => {
      setDot(false);
      setRinging(false);
    },
  };
}
