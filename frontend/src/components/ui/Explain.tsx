import { CircleHelp } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { Collapse } from "@/components/ui/Collapse";
import { cn } from "@/lib/cn";

/**
 * A «?» beside the one word that confuses, and a sentence under it.
 *
 * For a figure people read as something it is not. Everything else about a
 * screen belongs in its «Cómo funciona»: a page with a «?» on every label
 * explains nothing.
 */
export function Explain({
  about,
  title,
  className,
  children,
}: {
  /** Completes «Qué es …», which is the button's name. */
  about: string;
  title: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);

  return (
    <div className={className}>
      <div className="flex items-center">
        {title}
        <button
          type="button"
          aria-label={`Qué es ${about}`}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((is) => !is)}
          className={cn(
            "press -my-3 grid size-11 shrink-0 place-items-center rounded-full hover:text-cyan",
            open ? "text-cyan" : "text-faint",
          )}
        >
          <CircleHelp className="size-4" aria-hidden />
        </button>
      </div>
      <Collapse id={id} open={open}>
        <p className="max-w-prose pt-2 text-muted text-sm leading-relaxed">
          {children}
        </p>
      </Collapse>
    </div>
  );
}
