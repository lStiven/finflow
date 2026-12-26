import { useSuspenseQuery } from "@tanstack/react-query";
import { Check, ChevronDown, Plus, Target, TriangleAlert, Wallet } from "lucide-react";
import { type SubmitEvent, useId, useRef, useState } from "react";
import {
  type BudgetBody,
  type BudgetProgress,
  categoriesQuery,
  type UncappedCategory,
  useAmendBudget,
  useDeclareBudget,
} from "@/api/queries";
import { type BudgetWrong, budgetWrong } from "@/budgets/draft";
import { monthLabel } from "@/budgets/progress";
import { AmountField } from "@/components/ui/AmountField";
import { Button } from "@/components/ui/Button";
import { Collapse } from "@/components/ui/Collapse";
import { Failure } from "@/components/ui/Failure";
import { Field } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { formatAmountInput, parseAmount } from "@/lib/amount";
import { cn } from "@/lib/cn";
import { focusInvalid } from "@/lib/focusInvalid";
import { categoryLabel, UNCATEGORIZED } from "@/merchants/categories";

/** What the sheet was opened for: a new cap, a suggested one, or one to correct. */
export type Editing = {
  budget: BudgetProgress | null;
  preset: UncappedCategory | null;
  id: number;
};

export function BudgetSheet({
  open,
  editing,
  month,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: Editing;
  month: string;
  onClose: () => void;
  onSaved: (id: string, isNew: boolean) => void;
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={editing.budget ? "Cambiar el tope" : "Poner un tope"}
    >
      {/* Keyed by opening: a second cap must not start with the first one's figures. */}
      <BudgetForm
        key={editing.id}
        budget={editing.budget}
        preset={editing.preset}
        month={month}
        onSaved={onSaved}
      />
    </Sheet>
  );
}

/**
 * Declaring and correcting, in one form.
 *
 * **None of the categories ticked is the default**, which is «todo el mes» and
 * the cap most people want first. It is not an empty selection waiting to be
 * filled: the line under the title says what it means, because a form whose
 * valid state looks unfinished is one people abandon.
 */
function BudgetForm({
  budget,
  preset,
  month,
  onSaved,
}: {
  budget: BudgetProgress | null;
  preset: UncappedCategory | null;
  month: string;
  onSaved: (id: string, isNew: boolean) => void;
}) {
  const { data: categories } = useSuspenseQuery(categoriesQuery);
  const declare = useDeclareBudget();
  const amend = useAmendBudget();
  const saving = budget ? amend : declare;
  const form = useRef<HTMLFormElement>(null);
  const optionsId = useId();

  const pickable = categories.categories
    .filter((option) => option.value !== UNCATEGORIZED)
    .map(({ value, label }) => ({ value, label: categoryLabel(value, label) }));

  const [name, setName] = useState(
    budget?.name ??
      (preset
        ? (pickable.find((each) => each.value === preset.category)?.label ??
          preset.category)
        : ""),
  );
  const [chosen, setChosen] = useState<readonly string[]>(
    budget?.scope.categories ?? (preset ? [preset.category] : []),
  );
  const [limit, setLimit] = useState(budget ? formatAmountInput(budget.limit) : "");
  const [recurring, setRecurring] = useState(budget?.recurring ?? true);
  const [warnAt, setWarnAt] = useState(String(budget?.warn_at ?? 80));
  const [options, setOptions] = useState(false);
  const [wrong, setWrong] = useState<BudgetWrong>({});

  const forgive = (field: keyof BudgetWrong) =>
    setWrong(({ [field]: _, ...rest }) => rest);

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (saving.isPending) return;

    const amount = parseAmount(limit);
    const found = budgetWrong({ name, limit, categories: chosen, warnAt });
    setWrong(found);
    if (found.warnAt) setOptions(true);
    if (amount === null || Object.keys(found).length > 0) {
      focusInvalid(form.current);
      return;
    }

    const body: BudgetBody = {
      name: name.trim(),
      limit: amount,
      currency: (budget?.currency ?? preset?.currency ?? "COP") as "COP" | "USD",
      categories: [...chosen],
      // Carried, not dropped. `PUT` restates the budget whole, so an edit that
      // sent `[]` would silently widen a card-scoped cap to every account.
      accounts: [...(budget?.scope.accounts ?? [])],
      icon: budget?.icon ?? "",
      // The budget's own month when correcting one, never the month the screen
      // happens to be showing.
      month: recurring ? null : (budget?.month ?? month),
      warn_at: Number(warnAt),
    };

    if (budget) {
      amend.mutate(
        { id: budget.id, body },
        { onSuccess: (saved) => onSaved(saved.id, false) },
      );
    } else {
      declare.mutate(body, { onSuccess: (saved) => onSaved(saved.id, true) });
    }
  }

  return (
    <form ref={form} noValidate onSubmit={submit} className="flex flex-col gap-4 pt-2">
      <Field
        label="Nombre"
        icon={Target}
        value={name}
        placeholder="Salidas"
        error={wrong.name}
        onChange={(event) => {
          setName(event.target.value);
          forgive("name");
        }}
      />

      <AmountField
        label="Tope"
        icon={Wallet}
        value={limit}
        placeholder="600.000"
        error={wrong.limit}
        onChange={(value) => {
          setLimit(value);
          forgive("limit");
        }}
      />

      <fieldset className="flex flex-col">
        <legend className="mb-1 text-muted text-sm">Qué vigila</legend>
        <p aria-live="polite" className="mb-3 text-faint text-xs leading-relaxed">
          {chosen.length === 0
            ? "Sin marcar ninguna, vigila todo lo que gastes en el mes."
            : `Vigila ${chosen.length} ${chosen.length === 1 ? "categoría" : "categorías"}.`}
        </p>
        <div className="flex flex-wrap gap-2">
          {pickable.map(({ value, label }) => {
            const active = chosen.includes(value);
            const Mark = active ? Check : Plus;

            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setChosen((now) =>
                    active ? now.filter((each) => each !== value) : [...now, value],
                  );
                  forgive("categories");
                }}
                className={cn(
                  "press inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs",
                  active
                    ? "border-accent bg-accent/12 text-text"
                    : "border-line text-muted hover:border-accent/40 hover:text-text",
                )}
              >
                <Mark
                  key={String(active)}
                  aria-hidden
                  className={cn(
                    "size-3.5",
                    active ? "swap-in text-accent" : "text-faint",
                  )}
                />
                {label}
              </button>
            );
          })}
        </div>
        {wrong.categories ? (
          <p
            role="alert"
            data-invalid
            tabIndex={-1}
            className="swap-in mt-2 text-outgoing text-sm focus:outline-none"
          >
            {wrong.categories}
          </p>
        ) : null}
      </fieldset>

      <label className="flex items-center justify-between gap-3 rounded-xl border border-line bg-ink p-3.5">
        <span className="min-w-0">
          <span className="block font-medium text-sm">Se repite cada mes</span>
          <span className="block text-faint text-xs">
            Apágalo para que valga solo en {monthLabel(budget?.month ?? month)}.
          </span>
        </span>
        <input
          type="checkbox"
          className="size-5 shrink-0 accent-violet"
          checked={recurring}
          onChange={(event) => setRecurring(event.target.checked)}
        />
      </label>

      <div>
        <button
          type="button"
          onClick={() => setOptions((is) => !is)}
          aria-expanded={options}
          aria-controls={optionsId}
          className="press press-wide flex min-h-11 w-full items-center justify-between gap-3 rounded-lg text-left text-muted text-sm hover:text-text"
        >
          Cuándo avisar
          <ChevronDown
            aria-hidden
            className={cn("chevron-turn size-4 shrink-0", options && "rotate-180")}
          />
        </button>
        <Collapse id={optionsId} open={options}>
          <div className="pt-2 pb-1">
            <Field
              label="Avísame al"
              icon={TriangleAlert}
              inputMode="numeric"
              value={warnAt}
              placeholder="80"
              error={wrong.warnAt}
              hint="Por ciento del tope. A partir de ahí la barra se pone ámbar en esta pantalla; todavía no llega a Telegram."
              onChange={(event) => {
                setWarnAt(event.target.value);
                forgive("warnAt");
              }}
            />
          </div>
        </Collapse>
      </div>

      <Failure error={saving.error} />

      <Button
        type="submit"
        full
        busy={saving.isPending ? (budget ? "Guardando…" : "Poniendo…") : false}
      >
        <Check className="size-4" aria-hidden />
        {budget ? "Guardar" : "Poner el tope"}
      </Button>
    </form>
  );
}
