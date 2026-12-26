import { KeyRound } from "lucide-react";
import { type SubmitEvent, useRef, useState } from "react";
import { ApiError } from "@/api/client";
import { useAuth } from "@/auth/AuthContext";
import { identityErrorMessage } from "@/auth/errors";
import {
  LENGTH_MESSAGE,
  type PasswordField,
  passwordChangeProblem,
} from "@/auth/password";
import { Button } from "@/components/ui/Button";
import { Failure } from "@/components/ui/Failure";
import { Field } from "@/components/ui/Field";
import { FoldCard } from "@/components/ui/FoldCard";
import { Said } from "@/components/ui/Said";

const EMPTY = { current: "", next: "", confirmation: "" };

/**
 * Changing the password from inside the app.
 *
 * The current password is asked for even though this page is already behind a
 * session: a laptop left open on somebody's desk must not be enough to take
 * the account over. The API enforces that; the field is here because a form
 * that did not ask would look like it had been forgotten.
 *
 * What the copy has to get right is the consequence. The change ends every
 * session opened with the old password — on this device too, which is why the
 * API hands back a replacement token and `changePassword` adopts it. Said
 * plainly, that is a feature: it is how somebody who suspects their password
 * has leaked gets the other person out.
 */
export function PasswordCard() {
  const { changePassword } = useAuth();

  const [open, setOpen] = useState(false);
  const [values, setValues] = useState(EMPTY);
  const [wrong, setWrong] = useState<{ field: PasswordField; message: string } | null>(
    null,
  );
  const [failure, setFailure] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);

  const current = useRef<HTMLInputElement>(null);
  const next = useRef<HTMLInputElement>(null);
  const confirmation = useRef<HTMLInputElement>(null);
  const boxes = { current, next, confirmation };

  /** Said under the box it is about, with the focus already in it. */
  function point(field: PasswordField, message: string) {
    setWrong({ field, message });
    boxes[field].current?.focus();
  }

  function write(field: PasswordField, value: string) {
    setValues((all) => ({ ...all, [field]: value }));
    if (wrong?.field === field) setWrong(null);
  }

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setFailure(null);
    setWrong(null);

    const problem = passwordChangeProblem(values);
    if (problem) {
      point(problem.field, problem.message);
      return;
    }

    setBusy(true);
    try {
      await changePassword(values.current, values.next);
      setValues(EMPTY);
      setOpen(false);
      setChanged(true);
    } catch (cause) {
      // A wrong current password is a 403, not a 401: the session is fine, and
      // the client must not read it as one that ended. Saying which of the two
      // it was is safe here — whoever is asking already holds the account.
      if (cause instanceof ApiError && cause.status === 403) {
        point("current", "Esa no es tu contraseña actual.");
      } else {
        // The same function the other identity screens use: it is what makes
        // a 429 say how long to wait.
        setFailure(new Error(identityErrorMessage(cause)));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <FoldCard
        icon={KeyRound}
        title="Cambiar contraseña"
        hint="Se cierran las sesiones abiertas en otros dispositivos."
        open={open}
        onToggle={(next) => {
          setOpen(next);
          setChanged(false);
          // A password half typed does not wait behind a closed card.
          if (!next) {
            setValues(EMPTY);
            setWrong(null);
            setFailure(null);
          }
        }}
      >
        <form
          onSubmit={onSubmit}
          className="flex flex-col gap-4"
          // Tells password managers this is a change, not a sign-in, so they
          // offer to update the stored entry instead of filling the old one.
          autoComplete="off"
        >
          <Field
            ref={current}
            label="Contraseña actual"
            icon={KeyRound}
            type="password"
            autoComplete="current-password"
            value={values.current}
            error={wrong?.field === "current" ? wrong.message : null}
            onChange={(event) => write("current", event.target.value)}
          />
          <Field
            ref={next}
            label="Contraseña nueva"
            icon={KeyRound}
            type="password"
            autoComplete="new-password"
            hint={wrong?.field === "next" ? undefined : LENGTH_MESSAGE}
            value={values.next}
            error={wrong?.field === "next" ? wrong.message : null}
            onChange={(event) => write("next", event.target.value)}
          />
          <Field
            ref={confirmation}
            label="Repítela"
            icon={KeyRound}
            type="password"
            autoComplete="new-password"
            value={values.confirmation}
            error={wrong?.field === "confirmation" ? wrong.message : null}
            onChange={(event) => write("confirmation", event.target.value)}
          />
          <Failure error={failure} />
          <Button
            type="submit"
            className="self-start"
            busy={busy ? "Cambiando…" : false}
          >
            Cambiar contraseña
          </Button>
        </form>
      </FoldCard>

      {changed ? (
        <Said title="Contraseña cambiada">
          Las sesiones de tus otros dispositivos se cerraron. Aquí sigues dentro.
        </Said>
      ) : null}
    </div>
  );
}
