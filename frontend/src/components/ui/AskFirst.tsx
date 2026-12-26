import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Collapse } from "@/components/ui/Collapse";
import { Failure } from "@/components/ui/Failure";
import { bringIntoView } from "@/lib/bringIntoView";
import { cn } from "@/lib/cn";
import { useDismissOnEscape } from "@/lib/useDismissOnEscape";
import { useReducedMotion } from "@/lib/useReducedMotion";

/** `--time-panel`, plus a frame: only then is the page as tall as it will be. */
const OPEN_MS = 380;

const TONES = {
  danger: "border-outgoing/30 bg-outgoing/6",
  warn: "border-warn/30 bg-warn/7",
} as const;

/**
 * A button that asks before it does something hard to take back.
 *
 * The question unfolds where the button was, with the consequence written in
 * it, and nothing covers what it is about. `onYes` rejects when it fails: the
 * question then stays, saying why, because nothing happened.
 */
export function AskFirst({
  label,
  name,
  variant = "quiet",
  full = false,
  className,
  tone = "danger",
  question,
  children,
  yes,
  working,
  ready = true,
  onYes,
}: {
  /** What the button that asks says. */
  label: ReactNode;
  /** Its name, where `label` is only an icon. */
  name?: string;
  variant?: "ghost" | "quiet";
  full?: boolean;
  className?: string;
  tone?: keyof typeof TONES;
  question: string;
  /** What will happen, spelled out. */
  children: ReactNode;
  yes: ReactNode;
  /** The button while it works: «Eliminando…». */
  working: string;
  /** False while the consequence is not known yet, so nobody agrees to it. */
  ready?: boolean;
  onYes: () => Promise<unknown>;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const declined = useRef(false);
  const reduced = useReducedMotion();
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const no = useCallback(() => {
    declined.current = true;
    setError(null);
    setAsking(false);
  }, []);
  useDismissOnEscape(no, asking && !pending);

  // The focus goes with the question, and back to the button if it is «no».
  useEffect(() => {
    if (!asking) {
      if (declined.current) trigger.current?.focus({ preventScroll: true });
      declined.current = false;
      return;
    }
    box.current?.focus({ preventScroll: true });
    // On a phone the answers can open under the navigation bar.
    const timer = window.setTimeout(
      () => {
        if (actions.current) bringIntoView(actions.current, reduced);
      },
      reduced ? 0 : OPEN_MS,
    );
    return () => window.clearTimeout(timer);
  }, [asking, reduced]);

  async function onConfirm() {
    if (pending || !ready) return;
    setPending(true);
    setError(null);
    try {
      await onYes();
      setAsking(false);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause : new Error("No se pudo. Inténtalo otra vez."),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <Collapse open={!asking}>
        <Button
          ref={trigger}
          variant={variant}
          full={full}
          aria-label={name}
          aria-expanded={asking}
          className={cn("min-h-11 text-xs", className)}
          onClick={() => setAsking(true)}
        >
          {label}
        </Button>
      </Collapse>

      <Collapse open={asking}>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for the fields of a form, and this holds none */}
        <div
          ref={box}
          role="group"
          aria-label={question}
          tabIndex={-1}
          className={cn(
            "flex flex-col gap-3 rounded-xl border p-4 text-sm focus:outline-none",
            TONES[tone],
          )}
        >
          <p className="font-medium">{question}</p>
          <div className="flex flex-col gap-2 text-muted leading-relaxed">
            {children}
          </div>
          <Failure error={error} />
          <div ref={actions} className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              className="min-h-11 text-xs"
              disabled={!ready}
              busy={pending ? working : false}
              onClick={() => void onConfirm()}
            >
              {yes}
            </Button>
            <Button
              variant="quiet"
              className="min-h-11 text-xs"
              disabled={pending}
              onClick={no}
            >
              Mejor no
            </Button>
          </div>
        </div>
      </Collapse>
    </div>
  );
}
