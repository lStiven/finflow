import { ChevronDown } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { Collapse } from "@/components/ui/Collapse";
import { cn } from "@/lib/cn";

/** A question in one line, and its answer under it for whoever asks. */
export function More({
  question,
  className,
  children,
}: {
  question: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);

  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="press inline-flex min-h-11 items-center gap-1.5 rounded-lg text-left text-cyan text-sm hover:text-text"
      >
        {question}
        <ChevronDown
          className={cn("chevron-turn size-3.5 shrink-0", open && "rotate-180")}
          aria-hidden
        />
      </button>
      <Collapse id={id} open={open}>
        <div className="text-muted text-sm leading-relaxed">{children}</div>
      </Collapse>
    </div>
  );
}
