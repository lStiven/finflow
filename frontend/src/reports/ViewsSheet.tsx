import { Check, Pencil, Trash2 } from "lucide-react";
import { type SubmitEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { TEXT_LINK } from "@/reports/HowAmIDoing";
import {
  keepable,
  LONGEST_NAME,
  nameWrong,
  readViews,
  type SavedView,
  whyNotSave,
  writeViews,
} from "@/reports/savedViews";
import type { ReportSearch } from "@/reports/view";

const ICON_BUTTON =
  "press grid size-11 shrink-0 place-items-center rounded-lg text-faint hover:bg-surface-raised hover:text-text";

/**
 * The views with a name: open one, rename it, take it away, or save the one
 * on screen.
 *
 * Deleting asks nothing and can be undone from the same place: a view is a
 * handful of filters, and a question before each would cost more than it
 * protects.
 */
export function Views({
  userId,
  search,
  suggestion,
  onOpen,
}: {
  userId: string;
  search: ReportSearch;
  suggestion: string;
  onOpen: (search: ReportSearch) => void;
}) {
  const [views, setViews] = useState(() => readViews(userId));
  const [renaming, setRenaming] = useState<string | null>(null);
  const [gone, setGone] = useState<{ view: SavedView; at: number } | null>(null);
  const [said, setSaid] = useState("");
  const [failed, setFailed] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const refused = whyNotSave(search, views);

  const keep = (next: SavedView[], message: string) => {
    if (!writeViews(userId, next)) {
      setFailed(true);
      return false;
    }
    setFailed(false);
    setViews(next);
    setSaid(message);
    return true;
  };
  // The button that did it is gone with its row.
  const settle = () => body.current?.focus({ preventScroll: true });

  return (
    <div ref={body} tabIndex={-1} className="flex flex-col gap-6 focus:outline-none">
      <p role="status" className="sr-only">
        {said}
      </p>

      {views.length > 0 ? (
        <ul className="flex flex-col">
          {views.map((view) => (
            <li key={view.id} className="border-line border-b">
              {renaming === view.id ? (
                <Naming
                  label="Nombre de la vista"
                  start={view.name}
                  wrong={(name) => nameWrong(name, views, view.id)}
                  action="Guardar nombre"
                  onName={(name) => {
                    const next = views.map((each) =>
                      each.id === view.id ? { ...each, name } : each,
                    );
                    if (keep(next, `Ahora se llama «${name}».`)) {
                      setRenaming(null);
                      settle();
                    }
                  }}
                />
              ) : (
                <div className="flex items-center">
                  <button
                    type="button"
                    onClick={() => onOpen(view.search)}
                    className="press press-wide flex min-h-14 min-w-0 flex-1 items-center rounded-lg text-left text-sm hover:text-cyan"
                  >
                    <span className="truncate">{view.name}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Cambiar el nombre de ${view.name}`}
                    onClick={() => setRenaming(view.id)}
                    className={ICON_BUTTON}
                  >
                    <Pencil className="size-4" aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-label={`Borrar ${view.name}`}
                    onClick={() => {
                      const at = views.indexOf(view);
                      if (
                        keep(
                          views.filter((each) => each.id !== view.id),
                          `Borraste «${view.name}».`,
                        )
                      ) {
                        setGone({ view, at });
                        settle();
                      }
                    }}
                    className={ICON_BUTTON}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {gone ? (
        <p className="swap-in -mt-3 flex flex-wrap items-center gap-x-3 text-muted text-sm">
          Borraste «{gone.view.name}».
          <button
            type="button"
            onClick={() => {
              if (keep(views.toSpliced(gone.at, 0, gone.view), "La vista volvió.")) {
                setGone(null);
                settle();
              }
            }}
            className={TEXT_LINK}
          >
            Deshacer
          </button>
        </p>
      ) : null}

      <section>
        <h3 className="font-medium text-sm">Guardar lo que ves</h3>
        {refused ? (
          <p className="mt-2 text-muted text-sm leading-relaxed">{refused}</p>
        ) : (
          <Naming
            // A name of its own for each thing saved.
            key={views.length}
            label="Nombre"
            start={suggestion}
            wrong={(name) => nameWrong(name, views)}
            action="Guardar vista"
            onName={(name) => {
              const view = {
                id: `v${Date.now().toString(36)}`,
                name,
                search: keepable(search),
              };
              if (keep([...views, view], `Guardaste «${name}».`)) {
                setGone(null);
                settle();
              }
            }}
          />
        )}
        {failed ? (
          <p role="alert" className="mt-2 text-outgoing text-sm">
            Este navegador no dejó guardarla. Puede estar en modo privado.
          </p>
        ) : null}
        <p className="mt-4 text-faint text-sm leading-relaxed">
          Se guardan en este dispositivo: los filtros, nunca los montos.
        </p>
      </section>
    </div>
  );
}

function Naming({
  label,
  start,
  wrong,
  action,
  onName,
}: {
  label: string;
  start: string;
  wrong: (name: string) => string | null;
  action: string;
  onName: (name: string) => void;
}) {
  const [name, setName] = useState(start);
  const [error, setError] = useState<string | null>(null);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const found = wrong(name);
    setError(found);
    if (found === null) onName(name.trim());
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3 py-3">
      <Field
        label={label}
        value={name}
        maxLength={LONGEST_NAME}
        error={error}
        onChange={(event) => {
          setName(event.target.value);
          setError(null);
        }}
      />
      <Button type="submit" variant="ghost">
        <Check className="size-4" aria-hidden />
        {action}
      </Button>
    </form>
  );
}
