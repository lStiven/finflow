import { ChevronDown } from "lucide-react";
import { type ComponentType, type ReactNode, useId, useState } from "react";
import { Card } from "@/components/ui/Card";
import { Collapse } from "@/components/ui/Collapse";
import { cn } from "@/lib/cn";

/**
 * A card that is one line until somebody needs what is in it.
 *
 * The whole line opens it, not the chevron alone. It keeps its own state, or
 * takes `open` and `onToggle` from whoever has a reason to close it.
 */
export function FoldCard({
  icon: Icon,
  title,
  hint,
  startsOpen = false,
  open: held,
  onToggle,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  hint?: ReactNode;
  startsOpen?: boolean;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  children: ReactNode;
}) {
  const [own, setOwn] = useState(startsOpen);
  const open = held ?? own;
  const id = useId();

  return (
    <Card lift={false} className="px-5 py-2">
      <h2>
        <button
          type="button"
          onClick={() => {
            setOwn(!open);
            onToggle?.(!open);
          }}
          aria-expanded={open}
          aria-controls={id}
          className="press press-wide flex min-h-14 w-full items-center gap-3 rounded-lg text-left"
        >
          <Icon className="size-4 shrink-0 text-faint" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-sm">{title}</span>
            {hint ? (
              <span className="mt-0.5 block text-faint text-xs">{hint}</span>
            ) : null}
          </span>
          <ChevronDown
            className={cn(
              "chevron-turn size-4 shrink-0 text-faint",
              open && "rotate-180",
            )}
            aria-hidden
          />
        </button>
      </h2>
      <Collapse id={id} open={open}>
        <div className="flex flex-col gap-4 pt-2 pb-3">{children}</div>
      </Collapse>
    </Card>
  );
}
