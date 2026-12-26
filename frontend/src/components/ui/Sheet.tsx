import { X } from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useDismissOnEscape } from "@/lib/useDismissOnEscape";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { useReducedMotion } from "@/lib/useReducedMotion";
import { useScrollLock } from "@/lib/useScrollLock";

/** `--time-panel`, plus a frame: the panel is gone before it is removed. */
const LEAVE_MS = 380;
/** Where typing starts: not a tick box, nor the hidden twin of a `Select`. */
const WRITABLE = 'input:not([type="checkbox"]):not([tabindex="-1"])';
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A form over the page: up from the bottom on a phone, in from the side on a
 * wide screen, where the list it belongs to stays in view beside it.
 *
 * It takes the focus while it is open and gives it back to whatever opened it.
 * It sits below `Select`, whose own list has to open above it.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const reduced = useReducedMotion();
  const wide = useMediaQuery("(min-width: 640px)");
  const [shown, setShown] = useState(open);

  if (open && !shown) setShown(true);

  useEffect(() => {
    if (open || !shown) return;
    const timer = window.setTimeout(() => setShown(false), reduced ? 0 : LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [open, shown, reduced]);

  // Into the panel as it opens, and back out as it closes. On a phone the
  // focus lands on the panel: putting it in a field raises a keyboard over
  // half of what somebody just opened.
  const enter = useCallback(() => {
    const target = wide ? panel.current?.querySelector<HTMLElement>(WRITABLE) : null;
    (target ?? panel.current)?.focus({ preventScroll: true });
  }, [wide]);

  // Once per opening: crossing the breakpoint must not move the focus.
  // biome-ignore lint/correctness/useExhaustiveDependencies: explained above
  useEffect(() => {
    if (!open) return;
    opener.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    enter();

    return () => {
      const back = opener.current;
      // After the page has been handed back its scroll, or the browser would
      // scroll to the opener from the top.
      window.setTimeout(() => {
        if (back?.isConnected) back.focus({ preventScroll: true });
      }, 0);
    };
  }, [open]);

  // The same function for as long as it is open. A new one would put the sheet
  // back on top of the Escape stack, over a list that is open inside it.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useDismissOnEscape(
    useCallback(() => close.current(), []),
    open,
  );
  useScrollLock(open);

  if (!shown) return null;

  function keepInside(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab" || !panel.current) return;
    const stops = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (each) => !each.closest("[inert]"),
    );
    const first = stops[0];
    const last = stops.at(-1);
    const at = document.activeElement;

    if (event.shiftKey && (at === first || at === panel.current)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && at === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[60] flex flex-col justify-end sm:flex-row">
      <div
        aria-hidden
        data-leaving={!open}
        className="sheet-backdrop absolute inset-0 bg-ink/70"
        onClick={onClose}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal
        aria-labelledby={titleId}
        tabIndex={-1}
        inert={!open}
        data-leaving={!open}
        onKeyDown={keepInside}
        className="sheet-panel relative flex max-h-[92dvh] flex-col rounded-t-3xl border-line border-t bg-surface pb-[env(safe-area-inset-bottom)] shadow-2xl focus:outline-none sm:h-dvh sm:max-h-none sm:w-[26rem] sm:rounded-none sm:border-t-0 sm:border-l"
      >
        <div className="flex items-center justify-between gap-3 px-5 pt-3 pb-2 sm:pt-5">
          <h2 id={titleId} className="font-semibold text-lg">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="press -mr-2 grid size-11 place-items-center rounded-xl text-faint hover:bg-surface-raised hover:text-text"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
        <div className="overflow-y-auto overscroll-contain px-5 pb-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
