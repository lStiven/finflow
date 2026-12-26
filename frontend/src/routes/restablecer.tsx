import { createFileRoute, Link } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { type SubmitEvent, useRef, useState } from "react";
import { api, unwrap } from "@/api/client";
import { AccessDone } from "@/auth/AccessDone";
import { AccessFrame } from "@/auth/AccessFrame";
import { identityErrorMessage } from "@/auth/errors";
import { LENGTH_MESSAGE, newPasswordIssue } from "@/auth/password";
import { Button, buttonClass } from "@/components/ui/Button";
import { Failure } from "@/components/ui/Failure";
import { Field } from "@/components/ui/Field";

type Search = { token?: string };

export const Route = createFileRoute("/restablecer")({
  // The token arrives in the query string because that is where the emailed
  // link puts it. It is read, used once and never stored.
  validateSearch: (search: Record<string, unknown>): Search => ({
    token: typeof search.token === "string" ? search.token : undefined,
  }),
  component: ResetScreen,
});

/**
 * The page behind the emailed link.
 *
 * Deliberately not guarded by a session: whoever opens this cannot log in, and
 * the token in the link is the whole credential. Setting the password here
 * ends every session the account had, so it finishes by sending people to the
 * login form rather than signing them in.
 */
function ResetScreen() {
  const { token } = Route.useSearch();

  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [wrong, setWrong] = useState<{
    field: "password" | "confirmation";
    message: string;
  } | null>(null);
  const [failure, setFailure] = useState<Error | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  const second = useRef<HTMLInputElement>(null);

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || busy) return;
    setFailure(null);

    // Checked before sending, and the link is why. The API refuses a short
    // password without spending it, but it cannot check a second box at all —
    // and a typo in a password nobody can read back is what would lock
    // somebody out of the account they are in the middle of recovering.
    const issue = newPasswordIssue(password);
    if (issue) {
      setWrong({ field: "password", message: issue });
      first.current?.focus();
      return;
    }
    if (confirmation !== password) {
      setWrong({
        field: "confirmation",
        message: "Las dos contraseñas no coinciden.",
      });
      second.current?.focus();
      return;
    }

    setBusy(true);
    try {
      await unwrap(
        api.POST("/identity/password/reset", {
          body: { token, new_password: password },
        }),
      );
      setDone(true);
    } catch (cause) {
      setFailure(new Error(identityErrorMessage(cause)));
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <AccessFrame>
        <div className="rise flex flex-col gap-4">
          <h1 className="font-semibold text-2xl tracking-tight">Ese enlace no sirve</h1>
          <p className="text-muted text-sm leading-relaxed">
            Ábrelo tal como llegó al correo, completo. Si ya lo usaste o pasaron más de
            30 minutos, pide uno nuevo.
          </p>
          <Link to="/recuperar" className={buttonClass("primary", true)}>
            Pedir otro enlace
          </Link>
        </div>
      </AccessFrame>
    );
  }

  return (
    <AccessFrame back={!done}>
      {done ? (
        <AccessDone title="Contraseña guardada">
          <p className="text-muted text-sm leading-relaxed">
            Entra con la nueva. Las sesiones que estaban abiertas se cerraron: si
            alguien más tenía la anterior, ya no le sirve.
          </p>
          <Link to="/login" className={buttonClass("primary", true)}>
            Entrar
          </Link>
        </AccessDone>
      ) : (
        <div className="rise">
          <h1 className="font-semibold text-2xl tracking-tight">
            Elige una contraseña nueva
          </h1>
          <p className="mt-1.5 text-muted text-sm">Este enlace sirve una sola vez.</p>

          <form onSubmit={onSubmit} noValidate className="mt-6 flex flex-col gap-5">
            <Field
              ref={first}
              label="Contraseña nueva"
              icon={Lock}
              type="password"
              autoComplete="new-password"
              required
              hint={wrong?.field === "password" ? undefined : LENGTH_MESSAGE}
              value={password}
              error={wrong?.field === "password" ? wrong.message : null}
              onChange={(event) => {
                setPassword(event.target.value);
                setWrong(null);
              }}
            />
            <Field
              ref={second}
              label="Repítela"
              icon={Lock}
              type="password"
              autoComplete="new-password"
              required
              value={confirmation}
              error={wrong?.field === "confirmation" ? wrong.message : null}
              onChange={(event) => {
                setConfirmation(event.target.value);
                setWrong(null);
              }}
            />
            <Failure error={failure} />
            <Button
              type="submit"
              full
              busy={busy ? "Guardando…" : false}
              className="py-3.5"
            >
              Guardar contraseña
            </Button>
          </form>
        </div>
      )}
    </AccessFrame>
  );
}
