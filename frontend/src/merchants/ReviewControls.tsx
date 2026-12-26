import { useSuspenseQuery } from "@tanstack/react-query";
import { Check, Tag } from "lucide-react";
import { useState } from "react";
import {
  categoriesQuery,
  type Merchant,
  useConfirmMerchant,
  useCreateCategory,
  useEditMerchant,
} from "@/api/queries";
import { Collapse } from "@/components/ui/Collapse";
import { Failure } from "@/components/ui/Failure";
import { Select } from "@/components/ui/Select";
import { Working } from "@/components/ui/Working";
import { cn } from "@/lib/cn";
import { CategoryNameForm } from "@/merchants/CategoryNameForm";
import { categoryLabel, createCategoryError, labelFrom } from "@/merchants/categories";

/** The dropdown entry that opens the name field. Never a category value. */
const CREATE = "__create__";

/**
 * Reviewing a merchant is saying what it is, so the category *is* the
 * control: choosing one saves it, and that counts as reviewed. «Está bien»
 * is for when the guess was already right.
 *
 * Once answered it says so in the same place, for as long as the row is there.
 */
export function ReviewControls({
  merchant,
  labels,
  onReviewed,
}: {
  merchant: Merchant;
  labels: Record<string, string>;
  onReviewed: (message: string) => void;
}) {
  const { data } = useSuspenseQuery(categoriesQuery);
  const confirm = useConfirmMerchant(merchant.id);
  const edit = useEditMerchant(merchant.id);
  const create = useCreateCategory();
  const [naming, setNaming] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const saving = edit.isPending;
  const busy = confirm.isPending || saving;

  function choose(category: string, name = labelFrom(labels, category)) {
    confirm.reset();
    edit.mutate(
      { category },
      {
        onSuccess: () => {
          setAnswer(name);
          onReviewed(`${merchant.display_name} quedó en ${name}.`);
        },
      },
    );
  }

  async function onCreate(name: string) {
    setNameError(null);
    try {
      const created = await create.mutateAsync({ label: name });
      setNaming(false);
      choose(created.value, name);
    } catch (cause) {
      setNameError(createCategoryError(cause));
    }
  }

  if (answer !== null) {
    return (
      <p className="swap-in flex min-h-11 items-center gap-1.5 px-4 pb-3 pl-16 text-incoming text-xs sm:pb-0 sm:pl-0">
        <Check className="size-4" aria-hidden />
        {answer}
      </p>
    );
  }

  return (
    <div className="flex flex-col px-4 pb-3 pl-16 sm:py-2 sm:pl-0">
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        <Select
          variant="pill"
          icon={Tag}
          label={`Categoría de ${merchant.display_name}`}
          value={merchant.category}
          disabled={busy}
          options={[
            ...data.categories.map((option) => ({
              value: option.value,
              label: categoryLabel(option.value, option.label),
            })),
            { value: CREATE, label: "＋ Crear una categoría…" },
          ]}
          onChange={(event) => {
            if (event.target.value === CREATE) setNaming(true);
            else choose(event.target.value);
          }}
        />

        <button
          type="button"
          data-focus
          aria-disabled={busy || undefined}
          onClick={() => {
            if (busy) return;
            edit.reset();
            confirm.mutate(undefined, {
              onSuccess: () => {
                setAnswer("Revisado");
                onReviewed(`${merchant.display_name} quedó revisado.`);
              },
            });
          }}
          aria-label={`Está bien ${merchant.display_name}`}
          className={cn(
            "press inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-text text-xs hover:border-cyan/40 sm:min-h-9",
            busy && "cursor-progress opacity-80",
          )}
        >
          {busy ? (
            <Working className="size-3.5" />
          ) : (
            <Check className="size-3.5 text-incoming" aria-hidden />
          )}
          {busy ? "Guardando…" : "Está bien"}
        </button>
      </div>

      <Collapse open={naming}>
        <div className="pt-3 sm:w-80">
          <CategoryNameForm
            label="Nueva categoría"
            submitLabel="Crear y usar"
            pendingLabel="Creando…"
            pending={create.isPending}
            error={nameError}
            categories={data.categories}
            onSubmit={(name) => void onCreate(name)}
            onCancel={() => {
              setNaming(false);
              setNameError(null);
            }}
          />
        </div>
      </Collapse>

      <Failure error={confirm.error ?? edit.error} />
    </div>
  );
}
