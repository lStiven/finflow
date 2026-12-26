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

type Asked = {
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
};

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
  disabled = false,
  className,
  ...asked
}: Asked & {
  /** What the button that asks says. */
  label: ReactNode;
  /** Its name, where `label` is only an icon. */
  name?: string;
  variant?: "ghost" | "quiet";
  full?: boolean;
  /** While there is nothing to ask about yet. */
  disabled?: boolean;
  className?: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [asking, setAsking] = useState(false);

  return (
    <div>
      <Collapse open={!asking}>
        <Button
          ref={trigger}
          variant={variant}
          full={full}
          disabled={disabled}
          aria-label={name}
          aria-expanded={asking}
          className={cn("min-h-11 text-xs", className)}
          onClick={() => setAsking(true)}
        >
          {label}
        </Button>
      </Collapse>

      <Question
        asking={asking}
        onDone={(answered) => {
          setAsking(false);
          // After the button is back: inside a closed panel it takes no focus.
          if (!answered) {
            window.setTimeout(() => trigger.current?.focus({ preventScroll: true }), 0);
          }
        }}
        {...asked}
      />
    </div>
  );
}

/**
 * The question by itself, for a button that lives somewhere else.
 *
 * `onDone` says whether it was answered; giving the focus back after a «no» is
 * up to whoever holds the button.
 */
export function Question({
  asking,
  onDone,
  className,
  tone = "danger",
  question,
  children,
  yes,
  working,
  ready = true,
  onYes,
}: Asked & {
  asking: boolean;
  onDone: (answered: boolean) => void;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  const no = useCallback(() => {
    setError(null);
    done.current(false);
  }, []);
  useDismissOnEscape(no, asking && !pending);

  // The focus goes with the question.
  useEffect(() => {
    if (!asking) return;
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
      done.current(true);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause : new Error("No se pudo. Inténtalo otra vez."),
      );
    } finally {
      setPending(false);
    }
  }

  return (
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
          className,
        )}
      >
        <p className="font-medium">{question}</p>
        <div className="flex flex-col gap-2 text-muted leading-relaxed">{children}</div>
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
  );
}
