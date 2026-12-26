import { Check } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { Notice } from "@/components/ui/Notice";
import { bringIntoView } from "@/lib/bringIntoView";
import { useReducedMotion } from "@/lib/useReducedMotion";

/** `--time-panel`, plus a frame: the form it answers is still folding away. */
const FOLD_MS = 380;

/**
 * What just happened, said where it happened. The focus goes to it, because
 * the button that did it is usually gone. Give it a new `key` to say the next
 * thing.
 */
export function Said({ title, children }: { title: string; children?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as it appears
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
    const timer = window.setTimeout(
      () => {
        if (box.current) bringIntoView(box.current, reduced);
      },
      reduced ? 0 : FOLD_MS,
    );
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div ref={box} role="status" tabIndex={-1} className="focus:outline-none">
      <Notice tone="success" icon={Check} title={title} className="rise">
        {children}
      </Notice>
    </div>
  );
}
