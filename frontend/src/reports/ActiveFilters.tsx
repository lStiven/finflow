import { Link } from "@tanstack/react-router";
import { ArrowRight, X } from "lucide-react";
import { useRef } from "react";
import { formatIsoDayMonth } from "@/lib/dates";
import { TEXT_LINK } from "@/reports/links";
import type { View } from "@/reports/shape";
import { categorySearch, dropOf, type ReportSearch } from "@/reports/view";

/**
 * What the whole screen is filtered by, each with the way to take it off.
 *
 * It sits under the period because it scopes the same things, and stays at
 * hand further down: a figure read without its filter is another figure. Taking one off
 * removes its button, so the focus goes to the group and not to the top of
 * the page.
 */
export function ActiveFilters({
  view,
  search,
  nameOf,
  merchants,
  onChange,
}: {
  view: View;
  search: ReportSearch;
  nameOf: (category: string) => string;
  /** The ones on screen, which is where a merchant's name comes from. */
  merchants: readonly { key: string | null; label: string }[];
  onChange: (change: Partial<ReportSearch>) => void;
}) {
  const group = useRef<HTMLElement>(null);
  const filters = [
    ["categoria", view.category && nameOf(view.category)],
    [
      "comercio",
      view.merchantId &&
        (merchants.find(({ key }) => key === view.merchantId)?.label ?? "Un comercio"),
    ],
    ["dia", view.day && formatIsoDayMonth(view.day)],
  ] as const;
  if (!filters.some(([, name]) => name)) return null;

  return (
    <section
      ref={group}
      tabIndex={-1}
      aria-label="Filtros puestos"
      className="sticky top-0 z-10 -mx-2 -my-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-b-xl bg-ink/85 px-2 py-1.5 backdrop-blur-md focus:outline-none"
    >
      {filters.map(([key, name]) =>
        name ? (
          <button
            key={key}
            type="button"
            aria-label={`Quitar el filtro ${name}`}
            onClick={() => {
              group.current?.focus({ preventScroll: true });
              onChange(dropOf(key));
            }}
            className="press swap-in inline-flex min-h-11 max-w-full items-center gap-2 rounded-full border border-accent bg-accent/12 px-3.5 text-sm"
          >
            <span className="truncate">{name}</span>
            <X className="size-3.5 shrink-0 text-muted" aria-hidden />
          </button>
        ) : null,
      )}
      {view.category ? (
        <Link
          to="/reportes/categoria"
          search={categorySearch(search, view.category)}
          className={TEXT_LINK}
        >
          Abrir su reporte
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      ) : null}
    </section>
  );
}
