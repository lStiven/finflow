import { ArrowLeft, CircleHelp, Play } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useAuth } from "@/auth/AuthContext";
import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Sheet";
import { Tutorial } from "@/components/ui/Tutorial";
import type { Story } from "@/guides/stories";
import { cn } from "@/lib/cn";
import { markHelpSeen } from "@/lib/help";
import { useHelpHint } from "@/lib/useHelpHint";

export type PageHelp = {
  /** Stable per screen: it is what «ya lo leí» is remembered under. */
  id: string;
  /** Three at most, one sentence each: what the screen cannot say by itself. */
  points: readonly string[];
  /** The same idea in motion, step by step, for when the points are not enough. */
  story?: Story;
};

/**
 * A screen's title, one line about it, and its main action.
 *
 * What used to be a paragraph under the title lives in «Cómo funciona», which
 * opens for whoever asks and for nobody else.
 *
 * On a phone the title's line leaves its right end to the bell, which the
 * frame draws there, and the action goes beside the lead instead.
 */
export function PageHeader({
  title,
  lead,
  actions,
  help,
}: {
  title: string;
  lead?: ReactNode;
  actions?: ReactNode;
  help?: PageHelp;
}) {
  return (
    <header className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-x-3">
      <div className="flex min-h-11 items-center gap-x-1 pr-14 lg:col-start-1 lg:min-h-0 lg:pr-0">
        <h1 className="font-semibold text-2xl tracking-tight">{title}</h1>
        {help ? <Help key={help.id} help={help} /> : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 lg:contents">
        {lead ? (
          <p className="min-w-0 flex-1 basis-44 text-muted text-sm lg:col-start-1 lg:mt-1">
            {lead}
          </p>
        ) : null}
        {actions ? (
          <div className="flex items-center gap-2 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-end">
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  );
}

/** «Cómo funciona»: the button, the hint on it, and the sheet it opens. */
function Help({ help }: { help: PageHelp }) {
  const { session } = useAuth();
  const userId = session?.userId ?? "";
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const hint = useHelpHint(userId, help.id, button);

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          hint.clear();
          if (userId) markHelpSeen(userId, help.id);
          setOpen(true);
        }}
        className="press inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-2.5 text-faint text-xs hover:text-cyan lg:-my-2"
      >
        <span className="relative">
          <CircleHelp className="size-4" aria-hidden />
          {hint.ringing ? (
            <span
              aria-hidden
              data-help-ring
              onAnimationEnd={hint.settle}
              className="hint-ring absolute inset-0 rounded-full border-2 border-cyan"
            />
          ) : null}
          {hint.dot ? (
            <span
              aria-hidden
              data-help-dot
              className="-top-1 -right-1 absolute size-2 rounded-full bg-cyan ring-2 ring-ink"
            />
          ) : null}
        </span>
        <span className="max-sm:sr-only">Cómo funciona</span>
        {hint.dot ? <span className="sr-only">, sin leer</span> : null}
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title="Cómo funciona">
        {/* Clipped, so a level coming in sideways never scrolls the sheet. */}
        <div className="-mx-5 overflow-x-clip px-5">
          <HelpBody help={help} onDone={() => setOpen(false)} />
        </div>
      </Sheet>
    </>
  );
}

/** The points, and the walk-through one level further in for whoever wants it. */
function HelpBody({ help, onDone }: { help: PageHelp; onDone: () => void }) {
  const { points, story } = help;
  const [at, setAt] = useState<"arrived" | "story" | "points">("arrived");
  const landing = useRef<HTMLButtonElement>(null);

  // Each level replaces the button that led to it, so the focus goes along.
  useEffect(() => {
    if (at !== "arrived") landing.current?.focus({ preventScroll: true });
  }, [at]);

  if (story && at === "story") {
    return (
      <div key="story" className="step-in-forward flex flex-col gap-3">
        <div>
          <Button
            ref={landing}
            variant="quiet"
            className="-ml-4"
            onClick={() => setAt("points")}
          >
            <ArrowLeft className="size-4" aria-hidden />
            Volver a la ayuda
          </Button>
        </div>
        <Tutorial label={story.title} slides={story.slides} onDone={onDone} />
      </div>
    );
  }

  return (
    <div key="points" className={cn(at === "points" && "step-in-back")}>
      <ul className="flex flex-col divide-y divide-line">
        {points.map((point) => (
          <li key={point} className="flex gap-3 py-3.5 text-sm leading-relaxed">
            <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-cyan" />
            {point}
          </li>
        ))}
      </ul>
      {story ? (
        <Button
          ref={landing}
          variant="ghost"
          full
          className="mt-3"
          onClick={() => setAt("story")}
        >
          <Play className="size-4 text-cyan" aria-hidden />
          Verlo paso a paso
        </Button>
      ) : null}
    </div>
  );
}
