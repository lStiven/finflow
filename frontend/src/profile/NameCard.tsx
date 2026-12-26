import { Check, User } from "lucide-react";
import { type SubmitEvent, useRef, useState } from "react";
import { type Profile, useUpdateProfile } from "@/api/queries";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Collapse } from "@/components/ui/Collapse";
import { Failure } from "@/components/ui/Failure";
import { Field } from "@/components/ui/Field";

/** Who this account is: the address it signs in with, and the name to call them. */
export function NameCard({ profile }: { profile: Profile }) {
  const update = useUpdateProfile();
  const [name, setName] = useState(profile.name ?? "");
  const [saved, setSaved] = useState(false);
  const told = useRef<HTMLParagraphElement>(null);

  // Whitespace-only is what the backend refuses, and comparing the trimmed
  // value is also what keeps "save" from firing on a name nobody changed.
  const trimmed = name.trim();
  const changed = trimmed !== (profile.name ?? "");
  const emptied = changed && trimmed === "";

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!changed || emptied || update.isPending) return;
    setSaved(false);
    try {
      const next = await update.mutateAsync({ name: trimmed });
      setName(next.name ?? "");
      setSaved(true);
      // The button folds away now that nothing is left to save.
      told.current?.focus({ preventScroll: true });
    } catch {
      // `update.error` carries it, shown below.
    }
  }

  return (
    <Card lift={false} className="flex flex-col gap-5">
      <div className="flex items-center gap-4">
        <span
          aria-hidden
          className="grid size-14 shrink-0 place-items-center rounded-2xl bg-accent/15 font-semibold text-accent text-xl ring-1 ring-accent/30"
        >
          {initialOf(profile.name, profile.email)}
        </span>
        <div className="min-w-0">
          <p className="truncate font-medium">{profile.email}</p>
          <p className="mt-0.5 text-faint text-xs">
            Con este correo entras. Por ahora no se puede cambiar.
          </p>
        </div>
      </div>

      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <Field
          label="Nombre"
          icon={User}
          autoComplete="name"
          maxLength={80}
          placeholder="Como quieres que te llamemos"
          value={name}
          error={emptied ? "Escribe un nombre." : null}
          onChange={(event) => {
            setName(event.target.value);
            setSaved(false);
          }}
        />
        <Failure error={update.error} />
        {/* Together, so what is folded away leaves no gap behind it. */}
        <div>
          <Collapse open={(changed && !emptied) || update.isPending}>
            <div className="pt-1">
              <Button type="submit" busy={update.isPending ? "Guardando…" : false}>
                Guardar
              </Button>
            </div>
          </Collapse>
          <p
            ref={told}
            role="status"
            tabIndex={-1}
            className="text-incoming text-sm focus:outline-none"
          >
            {saved && !changed ? (
              <span className="swap-in flex items-center gap-1.5">
                <Check className="size-4 shrink-0" aria-hidden />
                Guardado. Así te llamamos desde ahora.
              </span>
            ) : null}
          </p>
        </div>
      </form>
    </Card>
  );
}

/** The avatar stands in for a picture there is no way to upload. */
function initialOf(name: string | null | undefined, email: string): string {
  const source = name?.trim() || email;
  return source.slice(0, 1).toUpperCase();
}
