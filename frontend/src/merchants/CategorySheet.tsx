/**
 * The categories somebody wrote, on the screen they belong to.
 *
 * Not a screen of its own: a category only means anything as the bucket a
 * comercio sits in. It opens in the sheet so that the list stays the subject,
 * and holds the three things a person wants: add one, fix a name they mistyped,
 * get rid of one they do not use.
 *
 * The categories the app ships are not in here. They are the same for
 * everybody and nobody may edit them, and sixteen rows with nothing to do would
 * bury the two that have something.
 */

import { useSuspenseQuery } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import {
  type CategoryOption,
  categoryUsageQuery,
  useCreateCategory,
  useDeleteCategory,
  useRenameCategory,
} from "@/api/queries";
import { Question } from "@/components/ui/AskFirst";
import { Button } from "@/components/ui/Button";
import { Collapse } from "@/components/ui/Collapse";
import { Sheet } from "@/components/ui/Sheet";
import { useLeaving } from "@/lib/useLeaving";
import { CategoryNameForm } from "@/merchants/CategoryNameForm";
import { createCategoryError } from "@/merchants/categories";

export function CategorySheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Tus categorías">
      <Panel />
    </Sheet>
  );
}

/** What somebody is doing, one thing at a time. */
type Doing = { kind: "create" | "rename" | "delete"; value: string } | null;

const keyOf = (category: CategoryOption) => category.value;

function Panel() {
  const { data } = useSuspenseQuery(categoryUsageQuery);
  const create = useCreateCategory();
  const add = useRef<HTMLDivElement>(null);
  const [doing, setDoing] = useState<Doing>(null);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState("");

  const mine = useMemo(() => data.categories.filter((each) => each.custom), [data]);
  const rows = useLeaving(mine, keyOf);

  /** Whatever was open folds, and the focus goes to what is there again. */
  function done(message = "") {
    setDoing(null);
    setError(null);
    setSaid(message);
    window.setTimeout(
      () => add.current?.querySelector("button")?.focus({ preventScroll: true }),
      0,
    );
  }

  async function onCreate(label: string) {
    setError(null);
    try {
      await create.mutateAsync({ label });
      done(`Categoría creada: ${label}.`);
    } catch (cause) {
      setError(createCategoryError(cause));
    }
  }

  return (
    <div className="flex flex-col gap-4 pt-1">
      <p className="text-muted text-sm leading-relaxed">
        {mine.length === 0
          ? "Las que trae Finflow siempre están. Aquí van las que escribas tú."
          : "Cambiarle el nombre a una no mueve nada: sus comercios se quedan en ella."}
      </p>

      {rows.length > 0 ? (
        <ul className="-mx-1 flex flex-col">
          {rows.map(({ item, leaving }) => (
            <li key={item.value} className="border-line border-b">
              <Collapse open={!leaving}>
                <Row
                  category={item}
                  categories={data.categories}
                  doing={doing?.value === item.value ? doing.kind : null}
                  onDoing={(kind) => {
                    setSaid("");
                    setDoing(kind === null ? null : { kind, value: item.value });
                  }}
                  onDone={done}
                />
              </Collapse>
            </li>
          ))}
        </ul>
      ) : null}

      <div>
        <Collapse open={doing?.kind === "create"}>
          <CategoryNameForm
            label="Nueva categoría"
            submitLabel="Crear"
            pendingLabel="Creando…"
            pending={create.isPending}
            error={error}
            categories={data.categories}
            onSubmit={(label) => void onCreate(label)}
            onCancel={() => done()}
          />
        </Collapse>
        <Collapse open={doing?.kind !== "create"}>
          <div ref={add}>
            <Button
              variant="ghost"
              full
              onClick={() => {
                setSaid("");
                setDoing({ kind: "create", value: "" });
              }}
            >
              <Plus className="size-4" aria-hidden />
              Nueva categoría
            </Button>
          </div>
        </Collapse>
      </div>

      <p role="status" className="min-h-5 text-incoming text-sm">
        {said ? (
          <span key={said} className="swap-in">
            {said}
          </span>
        ) : null}
      </p>
    </div>
  );
}

function Row({
  category,
  categories,
  doing,
  onDoing,
  onDone,
}: {
  category: CategoryOption;
  categories: readonly CategoryOption[];
  doing: "create" | "rename" | "delete" | null;
  onDoing: (kind: "rename" | "delete" | null) => void;
  onDone: (message: string) => void;
}) {
  const rename = useRenameCategory();
  const remove = useDeleteCategory();
  const row = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const used = category.usage ?? 0;

  /** Back to the button that opened it. */
  function back(which: "rename" | "delete") {
    setError(null);
    onDoing(null);
    window.setTimeout(
      () =>
        row.current
          ?.querySelector<HTMLElement>(`[data-opens="${which}"]`)
          ?.focus({ preventScroll: true }),
      0,
    );
  }

  async function onRename(label: string) {
    setError(null);
    try {
      await rename.mutateAsync({ value: category.value, label });
      back("rename");
    } catch (cause) {
      setError(createCategoryError(cause));
    }
  }

  return (
    <div ref={row} className="px-1">
      <div className="flex min-h-15 items-center gap-1">
        <span className="min-w-0 flex-1">
          <span key={category.label} className="swap-in block truncate text-sm">
            {category.label}
          </span>
          <span className="block text-faint text-xs">
            {used > 0
              ? `${used} comercio${used === 1 ? "" : "s"}`
              : "Sin comercios todavía"}
          </span>
        </span>
        <Button
          variant="quiet"
          data-opens="rename"
          aria-label={`Cambiar el nombre de ${category.label}`}
          aria-expanded={doing === "rename"}
          className="size-11 p-0"
          onClick={() => (doing === "rename" ? back("rename") : onDoing("rename"))}
        >
          <Pencil className="size-4" aria-hidden />
        </Button>
        <Button
          variant="quiet"
          data-opens="delete"
          aria-label={`Borrar ${category.label}`}
          aria-expanded={doing === "delete"}
          className="size-11 p-0 hover:text-outgoing"
          onClick={() => (doing === "delete" ? back("delete") : onDoing("delete"))}
        >
          <Trash2 className="size-4" aria-hidden />
        </Button>
      </div>

      <Collapse open={doing === "rename"}>
        <div className="pb-3">
          <CategoryNameForm
            label="Nombre"
            initial={category.label}
            submitLabel="Guardar"
            pendingLabel="Guardando…"
            pending={rename.isPending}
            error={error}
            // Its own name is not "taken" by anybody else, so correcting only
            // the spelling — mascotas to Mascotas — must not refuse itself.
            categories={categories.filter((other) => other.value !== category.value)}
            onSubmit={(label) => void onRename(label)}
            onCancel={() => back("rename")}
          />
        </div>
      </Collapse>

      <Question
        className="mb-3"
        asking={doing === "delete"}
        onDone={(answered) =>
          answered ? onDone(`Categoría borrada: ${category.label}.`) : back("delete")
        }
        question={`¿Borrar «${category.label}»?`}
        yes="Sí, borrar"
        working="Borrando…"
        onYes={() => remove.mutateAsync(category.value)}
      >
        <p>
          {used > 0
            ? `${used} comercio${used === 1 ? " vuelve" : "s vuelven"} a «Sin categoría», y sus movimientos con ${used === 1 ? "él" : "ellos"}. No se borra ningún movimiento.`
            : "No hay ningún comercio en ella, así que no se mueve nada."}
        </p>
      </Question>
    </div>
  );
}
