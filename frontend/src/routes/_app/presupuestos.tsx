/**
 * What you said you would spend, against what you have.
 *
 * Its own screen rather than a row inside Resumen: that one answers «cuánto
 * tengo, cuánto gasté, cuánto debo, cuánto entró» and gets a summary and a link.
 *
 * **Nothing here moves money.** A ceiling is a statement, not a transaction: no
 * balance changes, no movement is written, and nothing is blocked when one is
 * passed. The app is not the one spending.
 *
 * **And nothing here rings a phone.** A movement has no category at the moment
 * it is recorded — Financial keeps the bank's text and joins it to a merchant
 * when the answer is read — so nothing at write time knows which budget a
 * purchase belongs to.
 *
 * **A budget is a scope, not a category.** It carries a name, it may gather
 * several categories or none at all, and two of them may overlap on purpose.
 *
 * This file is the address, the loading and what outlives a month; the parts are
 * in `budgets/`, and what has a right answer is in `budgets/progress.ts`.
 */

import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Check, Plus } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import {
  type BudgetProgress,
  budgetsQuery,
  categoriesQuery,
  type UncappedCategory,
} from "@/api/queries";
import type { Saved } from "@/budgets/BudgetCard";
import { BudgetList } from "@/budgets/BudgetList";
import { BudgetSheet, type Editing } from "@/budgets/BudgetSheet";
import { CapsTally } from "@/budgets/CapsTally";
import { FirstBudget } from "@/budgets/FirstBudget";
import { allCaps } from "@/budgets/progress";
import { Money } from "@/components/Money";
import { MonthBar } from "@/components/MonthBar";
import { PageHeader, type PageHelp } from "@/components/PageHeader";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Notice";
import { cn } from "@/lib/cn";
import { currentMonthKey } from "@/lib/dates";
import { useDirection } from "@/lib/useDirection";
import { categoryLabel } from "@/merchants/categories";
import { useAskedSearch } from "@/navigation/useAskedSearch";

/**
 * The month on screen, in the address: back undoes paging to another month,
 * and a link to December opens December. Absent means the current one.
 */
type BudgetsSearch = { mes?: string };

const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

function readSearch(raw: Record<string, unknown>): BudgetsSearch {
  return typeof raw.mes === "string" && MONTH_KEY.test(raw.mes) ? { mes: raw.mes } : {};
}

export const Route = createFileRoute("/_app/presupuestos")({
  validateSearch: readSearch,
  loaderDeps: ({ search }) => ({ mes: search.mes }),
  loader: ({ context, deps }) =>
    Promise.all([
      context.queryClient.query(budgetsQuery(deps.mes ?? null)),
      // The picker needs them, and so does every label on this screen: a
      // scope holds category *values* and only this list knows their names.
      context.queryClient.query({ ...categoriesQuery, staleTime: "static" }),
    ]),
  component: BudgetsScreen,
});

function BudgetsScreen() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const { data: view } = useSuspenseQuery(budgetsQuery(search.mes ?? null));
  const { data: categories } = useSuspenseQuery(categoriesQuery);

  // The month's name answers the finger; the caps stay, dimmed, until the
  // month asked for is here.
  const current = currentMonthKey();
  const asked = useAskedSearch("/presupuestos", search, readSearch).mes ?? current;
  const waiting = asked !== (search.mes ?? current);
  const from = useDirection(view.month);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Editing>({
    budget: null,
    preset: null,
    id: 0,
  });
  const [saved, setSaved] = useState<(Saved & { month: string }) | null>(null);
  const [first, setFirst] = useState(false);
  const [removed, setRemoved] = useState<string | null>(null);
  // Read when an answer arrives, which may be after the sheet was opened.
  const writing = useRef(false);

  // What was done is said once: coming back to its month must not say it again,
  // nor take the focus from the arrow that was pressed.
  const [shown, setShown] = useState(view.month);
  if (shown !== view.month) {
    setShown(view.month);
    setSaved(null);
    setRemoved(null);
  }

  const empty = view.budgets.length === 0;
  // Said on the month it happened in: another one did not just get a cap.
  const here = saved?.month === view.month ? saved : null;

  const labels = useMemo(
    () =>
      Object.fromEntries(
        categories.categories.map((option) => [
          option.value,
          categoryLabel(option.value, option.label),
        ]),
      ),
    [categories],
  );

  function edit(budget: BudgetProgress | null, preset: UncappedCategory | null = null) {
    setSaved(null);
    setRemoved(null);
    setEditing(({ id }) => ({ budget, preset, id: id + 1 }));
    setSheetOpen(true);
    writing.current = true;
  }

  function closeSheet() {
    setSheetOpen(false);
    writing.current = false;
  }

  function onSaved(id: string, isNew: boolean) {
    closeSheet();
    setFirst(empty);
    setSaved({ id, isNew, count: editing.id, month: view.month });
  }

  return (
    <>
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Presupuestos"
          lead="Un tope para lo que quieras, y cómo vas contra él."
          help={HELP}
          actions={
            empty ? null : (
              <Button onClick={() => edit(null)}>
                <Plus className="size-4" aria-hidden />
                Poner un tope
              </Button>
            )
          }
        />

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
          {/* A budget can govern one month only: without a way to get to
              December, «este diciembre sí gasto más» is a cap nobody sees. */}
          <MonthBar
            month={asked}
            onChange={(next) =>
              void navigate({
                search: next === current ? {} : { mes: next },
                resetScroll: false,
              })
            }
            className="sm:order-2 sm:w-72"
          />
          {empty ? null : (
            <div className={cn("transition-opacity sm:w-96", waiting && "opacity-45")}>
              <CapsTally caps={allCaps(view.totals)} />
            </div>
          )}
        </div>

        {/* What comes in sideways starts past the edge of a phone, and one
            frame of that is enough to leave the whole page wider. */}
        <div className="-mx-4 overflow-x-clip px-4">
          <div
            key={view.month}
            aria-busy={waiting}
            className={cn(
              "flex flex-col gap-6 transition-opacity",
              from && `step-in-${from}`,
              waiting && "opacity-45",
            )}
          >
            {empty ? (
              <FirstBudget
                takeFocus={removed !== null}
                onDeclared={(id) => {
                  // Somebody already writing the next one is left to it.
                  if (!writing.current) onSaved(id, true);
                }}
                onChooseCategories={() => edit(null)}
              />
            ) : (
              <>
                {first && here ? (
                  <Notice
                    tone="success"
                    icon={Check}
                    title="Listo, tu primer tope está puesto"
                    className="rise"
                  >
                    La barra se mueve sola con cada gasto. Cuando quieras, agrega otro
                    para una categoría.
                  </Notice>
                ) : null}
                <BudgetList
                  budgets={view.budgets}
                  labels={labels}
                  month={view.month}
                  saved={here}
                  onEdit={(budget) => edit(budget)}
                  onRemoved={(budget) => {
                    setSaved(null);
                    setRemoved(budget.name);
                  }}
                />
              </>
            )}

            <Suggestions
              suggestions={view.suggestions}
              labels={labels}
              onChoose={(offer) => edit(null, offer)}
            />
          </div>
        </div>

        <p aria-live="polite" className="sr-only">
          {here
            ? here.isNew
              ? "Tope puesto."
              : "Tope guardado."
            : removed
              ? `Tope quitado: ${removed}.`
              : ""}
        </p>
      </div>

      <BudgetSheet
        open={sheetOpen}
        editing={editing}
        month={view.month}
        onClose={closeSheet}
        onSaved={onSaved}
      />
    </>
  );
}

const HELP: PageHelp = {
  id: "presupuestos",
  points: [
    "Un tope solo avisa: no mueve saldos ni bloquea compras.",
    "Sin categorías, un tope cuenta todo lo que gastes en el mes.",
    "Dos topes pueden contar el mismo gasto, por eso no se suman entre sí.",
  ],
};

/**
 * Where the money goes and nothing is watching.
 *
 * Offered, never created, and it is what makes this screen worth opening the
 * first time, when there is nothing declared.
 */
function Suggestions({
  suggestions,
  labels,
  onChoose,
}: {
  suggestions: readonly UncappedCategory[];
  labels: Record<string, string>;
  onChoose: (offer: UncappedCategory) => void;
}) {
  if (suggestions.length === 0) return null;

  return (
    <Card lift={false} className="px-4 py-3 sm:px-5">
      <h2 className="py-1 font-medium text-sm">Donde más se te va, y sin tope</h2>
      <ul className="divide-y divide-line">
        {suggestions.map((offer) => (
          <li key={`${offer.category}:${offer.currency}`}>
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => onChoose(offer)}
              className="press press-wide flex min-h-13 w-full items-center gap-3 rounded-lg text-left hover:text-text"
            >
              <span className="min-w-0 flex-1 truncate text-sm">
                {labels[offer.category] ?? offer.category}
              </span>
              <Money amount={offer.spent} currency={offer.currency} size="sm" />
              <span className="inline-flex items-center gap-1 text-cyan text-xs">
                <Plus className="size-3.5" aria-hidden />
                Poner tope
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
