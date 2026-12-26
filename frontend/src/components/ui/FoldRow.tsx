import { ChevronDown } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { Collapse } from "@/components/ui/Collapse";
import { cn } from "@/lib/cn";

/**
 * A line of a card that opens in place, for what is behind what it says.
 *
 * `FoldCard` is a whole card folded; this is one row among others, with the
 * line above it that keeps them apart. The whole row is the target.
 */
export function FoldRow({
  face,
  onOpen,
  children,
}: {
  /** What the row says while it is closed. */
  face: ReactNode;
  /** The first time somebody asks. */
  onOpen?: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);

  return (
    <div className="border-line border-t">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          if (!open) onOpen?.();
          setOpen(!open);
        }}
        className="press press-wide flex min-h-14 w-full items-center gap-3 rounded-lg py-2 text-left"
      >
        <span className="min-w-0 flex-1">{face}</span>
        <ChevronDown
          className={cn(
            "chevron-turn size-4 shrink-0 text-faint",
            open && "rotate-180",
          )}
          aria-hidden
        />
      </button>
      <Collapse id={id} open={open}>
        <div className="pb-4">{children}</div>
      </Collapse>
    </div>
  );
}
