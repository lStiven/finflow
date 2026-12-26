import { Ban, Sparkles } from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { Card } from "@/components/ui/Card";
import { useReducedMotion } from "@/lib/useReducedMotion";

/** The pieces the two long guides are written with. */

const slug = (title: string) =>
  title
    .normalize("NFD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .toLowerCase();

/** What is in a long guide, to go straight to the part somebody came for. */
export function GuideIndex({ titles }: { titles: readonly string[] }) {
  const reduced = useReducedMotion();

  return (
    <nav aria-label="En esta guía">
      <p className="text-faint text-xs">En esta guía</p>
      <ol className="mt-1 grid grid-cols-1 sm:grid-cols-2 sm:gap-x-6">
        {titles.map((title) => (
          <li key={title}>
            <a
              href={`#${slug(title)}`}
              onClick={(event) => {
                const heading = document.getElementById(slug(title));
                if (!heading) return;
                event.preventDefault();
                heading.focus({ preventScroll: true });
                heading.scrollIntoView({
                  behavior: reduced ? "auto" : "smooth",
                  block: "start",
                });
              }}
              className="press flex min-h-11 items-center text-cyan text-sm underline-offset-4 hover:underline"
            >
              {title}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function Section({
  icon: Icon,
  title,
  lead,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  lead: string;
  children: ReactNode;
}) {
  return (
    <Card lift={false} className="flex flex-col gap-5">
      <div className="flex items-start gap-3.5">
        <span
          aria-hidden
          className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-ink"
        >
          <Icon className="size-4 text-cyan" />
        </span>
        <div className="min-w-0">
          {/* Where the index lands: the focus goes with the scroll. */}
          <h2
            id={slug(title)}
            tabIndex={-1}
            className="scroll-mt-10 font-medium focus:outline-none"
          >
            {title}
          </h2>
          <p className="mt-0.5 text-faint text-xs">{lead}</p>
        </div>
      </div>

      <div className="flex flex-col gap-3.5 text-muted text-sm leading-relaxed">
        {children}
      </div>
    </Card>
  );
}

/** The aside that carries the thing people get wrong most often. */
export function Note({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2.5 rounded-xl border border-line bg-ink p-3.5">
      <Sparkles aria-hidden className="mt-0.5 size-4 shrink-0 text-cyan" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

export function Case({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border-line/70 border-l-2 pl-4">
      <p className="font-medium text-sm text-text">{title}</p>
      <p className="mt-1">{children}</p>
    </div>
  );
}

export function Never({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5">
      <Ban aria-hidden className="mt-0.5 size-4 shrink-0 text-faint" />
      <span className="min-w-0">{children}</span>
    </li>
  );
}
