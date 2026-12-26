import { createFileRoute, redirect } from "@tanstack/react-router";
import { AtSign } from "lucide-react";
import { type SubmitEvent, useEffect, useRef, useState } from "react";
import { api, unwrap } from "@/api/client";
import { AccessDone } from "@/auth/AccessDone";
import { AccessFrame } from "@/auth/AccessFrame";
import { emailIssue } from "@/auth/access";
import { identityErrorMessage } from "@/auth/errors";
import { Button } from "@/components/ui/Button";
import { Failure } from "@/components/ui/Failure";
import { Field } from "@/components/ui/Field";

export const Route = createFileRoute("/recuperar")({
  beforeLoad: ({ context }) => {
    // Somebody already signed in does not need this: they can change their
    // password from `/perfil` without going through their inbox.
    if (context.session) throw redirect({ to: "/" });
  },
  component: RecoverScreen,
});

/**
 * "I cannot get in."
 *
 * The screen says the same thing whether or not the address has an account,
 * because the API does: it answers 202 either way and mails something either
 * way. Reporting "no existe esa cuenta" here would hand back exactly the
 * answer the API refuses to give.
 */
function RecoverScreen() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [back, setBack] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const [failure, setFailure] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLInputElement>(null);

  // Back from the answer, the way in is the address again.
  useEffect(() => {
    if (back) box.current?.focus({ preventScroll: true });
  }, [back]);

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setFailure(null);

    const issue = emailIssue(email);
    if (issue) {
      setWrong(issue);
      box.current?.focus();
      return;
    }

    setBusy(true);
    try {
      await unwrap(
        api.POST("/identity/password/forgot", { body: { email: email.trim() } }),
      );
      setSent(true);
    } catch (cause) {
      // A 429 here is the per-address cap, and its `Retry-After` is the only
      // thing the endpoint will say — it will not confirm whether the address
      // has an account.
      setFailure(new Error(identityErrorMessage(cause)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AccessFrame>
      {sent ? (
        <AccessDone title="Revisa tu correo">
          <p className="text-muted text-sm leading-relaxed">
            Si hay una cuenta con{" "}
            <span className="break-words text-text">{email.trim()}</span>, le enviamos
            un enlace para elegir una contraseña nueva. Vence en 30 minutos y sirve una
            sola vez.
          </p>
          <p className="text-faint text-xs">
            ¿No llegó? Revisa spam. Puedes pedir otro en un minuto.
          </p>
          <Button
            variant="ghost"
            className="self-start"
            onClick={() => {
              setBack(true);
              setSent(false);
            }}
          >
            Usar otro correo
          </Button>
        </AccessDone>
      ) : (
        <div className={back ? "step-in-back" : "rise"}>
          <h1 className="font-semibold text-2xl tracking-tight">
            ¿Olvidaste tu contraseña?
          </h1>
          <p className="mt-1.5 text-muted text-sm">
            Escribe tu correo y te enviamos un enlace para cambiarla.
          </p>

          <form onSubmit={onSubmit} noValidate className="mt-6 flex flex-col gap-5">
            <Field
              ref={box}
              label="Correo"
              icon={AtSign}
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder="tu@correo.com"
              required
              value={email}
              error={wrong}
              onChange={(event) => {
                setEmail(event.target.value);
                setWrong(null);
              }}
            />
            <Failure error={failure} />
            <Button
              type="submit"
              full
              busy={busy ? "Enviando…" : false}
              className="py-3.5"
            >
              Enviar enlace
            </Button>
          </form>
        </div>
      )}
    </AccessFrame>
  );
}
