import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { buttonClass } from "@/components/ui/Button";
import { cn } from "@/lib/cn";

const HOLD_MS = 800;

/**
 * For something that cannot be taken back: hold it down and it happens.
 *
 * Holding is the shortcut and never the only way. A tap, Enter or a screen
 * reader's click calls `onTap`, which is where the question gets asked with
 * words. Letting go early empties the button from wherever it had filled to.
 */
export function HoldButton({
  onHold,
  onTap,
  disabled = false,
  className,
  children,
  ...rest
}: {
  onHold: () => void;
  onTap: () => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
  "aria-label"?: string;
  "data-asks"?: string;
}) {
  const [holding, setHolding] = useState(false);
  const timer = useRef(0);
  /** The press that already did its work must not also count as a tap. */
  const held = useRef(false);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function stop() {
    window.clearTimeout(timer.current);
    setHolding(false);
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={(event) => {
        // A second finger must not start a count that nobody can stop.
        if (event.button !== 0 || !event.isPrimary) return;
        window.clearTimeout(timer.current);
        held.current = false;
        setHolding(true);
        timer.current = window.setTimeout(() => {
          held.current = true;
          setHolding(false);
          onHold();
        }, HOLD_MS);
      }}
      // A finger is captured by what it first touched, so it never «leaves»:
      // sliding off to back out has to be measured.
      onPointerMove={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        const inside =
          event.clientX >= box.left &&
          event.clientX <= box.right &&
          event.clientY >= box.top &&
          event.clientY <= box.bottom;
        if (!inside) stop();
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      // A long press on a phone opens a menu over the button being held.
      onContextMenu={(event) => event.preventDefault()}
      onClick={() => {
        if (held.current) held.current = false;
        else onTap();
      }}
      className={cn(
        buttonClass("ghost"),
        "relative touch-manipulation select-none overflow-hidden text-outgoing",
        className,
      )}
      {...rest}
    >
      <span
        aria-hidden
        data-holding={holding}
        style={{ "--hold": `${HOLD_MS}ms` } as CSSProperties}
        className="hold-fill absolute inset-0 bg-outgoing/25"
      />
      <span className="relative inline-flex items-center gap-2">{children}</span>
    </button>
  );
}
