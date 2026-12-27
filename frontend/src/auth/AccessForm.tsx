import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  AtSign,
  Check,
  Clock3,
  KeyRound,
  Lock,
  User,
  X,
} from "lucide-react";
import { type SubmitEvent, useEffect, useId, useRef, useState } from "react";
import { ApiError } from "@/api/errors";
import { useAuth } from "@/auth/AuthContext";
import {
  type AccessField,
  type AccessMode,
  accessProblem,
  ticketSurvives,
} from "@/auth/access";
import { identityErrorMessage } from "@/auth/errors";
import { codeLooksComplete, LENGTH_MESSAGE, normalizeCode } from "@/auth/password";
import { Button } from "@/components/ui/Button";
import { Collapse } from "@/components/ui/Collapse";
import { Failure } from "@/components/ui/Failure";
import { Field } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { Tabs } from "@/components/ui/Tabs";
import { cn } from "@/lib/cn";

const COPY: Record<
  AccessMode,
  { title: string; lead: string; submit: string; busy: string }
> = {
  login: {
    title: "Hola de nuevo",
    lead: "Entra y mira en qué va tu mes.",
    submit: "Entrar",
    busy: "Entrando…",
  },
  register: {
    title: "Crea tu cuenta",
    lead: "Con un correo y una contraseña.",
    submit: "Enviar código",
    busy: "Enviando código…",
  },
};

/**
 * The door: signing in, or signing up in two steps.
 *
 * Changing from one to the other keeps the same form. What is only asked of a
 * new account unfolds in its place, and an address already typed stays typed.
 */
export function AccessForm({
  mode,
  onMode,
}: {
  mode: AccessMode;
  onMode: (mode: AccessMode) => void;
}) {
  const { login, requestVerification, sessionEnd, dismissSessionEnd } = useAuth();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [step, setStep] = useState<"arrived" | "details" | "code">("arrived");
  const [wrong, setWrong] = useState<{ field: AccessField; message: string } | null>(
    null,
  );
  const [failure, setFailure] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);

  const lengthId = useId();
  const emailBox = useRef<HTMLInputElement>(null);
  const passwordBox = useRef<HTMLInputElement>(null);
  const isRegister = mode === "register";
  const copy = COPY[mode];

  // Back from the code, what they came to change is the address.
  useEffect(() => {
    if (step === "details") emailBox.current?.focus({ preventScroll: true });
  }, [step]);

  /** Said under the box it is about, with the focus already in it. */
  function point(field: AccessField, message: string) {
    setWrong({ field, message });
    (field === "email" ? emailBox : passwordBox).current?.focus();
  }

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setWrong(null);
    setFailure(null);

    const problem = accessProblem(mode, { email, password });
    if (problem) {
      point(problem.field, problem.message);
      return;
    }

    setBusy(true);
    try {
      if (isRegister) {
        // Nothing is created yet — this only sends mail. The account is made
        // by the next step, with the ticket that code buys.
        await requestVerification(email.trim());
        setStep("code");
        setBusy(false);
      } else {
        await login(email.trim(), password);
        // No navigation here on purpose. The new session invalidates the
        // router (see `RoutedApp`), the route's own `beforeLoad` then re-runs
        // and redirects to `/`. Navigating as well would race that redirect.
        // `busy` deliberately stays true: the form is on its way out.
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        point("password", identityErrorMessage(cause));
        passwordBox.current?.select();
      } else {
        setFailure(new Error(identityErrorMessage(cause)));
      }
      setBusy(false);
    }
  }

  if (step === "code") {
    return (
      <CodeStep
        name={name}
        email={email.trim()}
        password={password}
        onBack={() => setStep("details")}
      />
    );
  }

  return (
    <div className={cn(step === "details" && "step-in-back")}>
      <Collapse open={sessionEnd === "expired"}>
        <div className="pb-6">
          <ExpiredNotice onDismiss={dismissSessionEnd} />
        </div>
      </Collapse>
      {sessionEnd === "deleted" ? (
        <div className="pb-6">
          <DeletedNotice />
        </div>
      ) : null}

      <Tabs
        label="Entrar o crear cuenta"
        value={mode}
        options={[
          { value: "login", label: "Entrar" },
          { value: "register", label: "Crear cuenta" },
        ]}
        onChange={(next) => {
          if (busy || next === mode) return;
          setWrong(null);
          setFailure(null);
          onMode(next);
        }}
      />

      <header key={mode} className="swap-in mt-6">
        <h1 className="font-semibold text-2xl tracking-tight">{copy.title}</h1>
        <p className="mt-1.5 text-muted text-sm">{copy.lead}</p>
      </header>

      <form onSubmit={onSubmit} noValidate className="mt-6 flex flex-col gap-5">
        <div>
          <Collapse open={isRegister}>
            <div className="pb-5">
              <Field
                label="Nombre"
                icon={User}
                autoComplete="name"
                maxLength={80}
                placeholder="Como quieres que te llamemos"
                hint="Opcional. Lo puedes cambiar después."
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
          </Collapse>
          <Field
            ref={emailBox}
            label="Correo"
            icon={AtSign}
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder="tu@correo.com"
            required
            value={email}
            error={wrong?.field === "email" ? wrong.message : null}
            onChange={(event) => {
              setEmail(event.target.value);
              setWrong(null);
            }}
          />
        </div>

        <div>
          <Field
            ref={passwordBox}
            label="Contraseña"
            icon={Lock}
            type="password"
            autoComplete={isRegister ? "new-password" : "current-password"}
            required
            value={password}
            error={wrong?.field === "password" ? wrong.message : null}
            onChange={(event) => {
              setPassword(event.target.value);
              setWrong(null);
            }}
            {...(isRegister && wrong === null ? { "aria-describedby": lengthId } : {})}
          />
          {/* The backend asks for length and nothing else: composition rules
              are known to push people toward predictable patterns. */}
          <Collapse open={isRegister && wrong?.field !== "password"}>
            <p id={lengthId} className="pt-2 text-faint text-xs">
              {LENGTH_MESSAGE}
            </p>
          </Collapse>
        </div>

        <Failure error={failure} />

        <Button type="submit" full busy={busy ? copy.busy : false} className="py-3.5">
          {copy.submit}
        </Button>
      </form>

      <Collapse open={!isRegister}>
        <p className="-mb-3 pt-2 text-center text-xs">
          <Link
            to="/recuperar"
            className="press inline-flex min-h-11 items-center px-3 text-muted underline-offset-4 hover:text-text hover:underline"
          >
            ¿Olvidaste tu contraseña?
          </Link>
        </p>
      </Collapse>
    </div>
  );
}

function statusOf(cause: unknown): number | null {
  return cause instanceof ApiError ? cause.status : null;
}

/** The second half of signing up: proving the address answers. */
function CodeStep({
  name,
  email,
  password,
  onBack,
}: {
  name: string;
  email: string;
  password: string;
  onBack: () => void;
}) {
  const { confirmVerification, login, register, requestVerification } = useAuth();
  const [code, setCode] = useState("");
  const [wrong, setWrong] = useState<string | null>(null);
  const [failure, setFailure] = useState<Error | null>(null);
  const [busy, setBusy] = useState<"creating" | "resending" | null>(null);
  const [resent, setResent] = useState(false);
  // What the code bought. The code only works once, so a registration that
  // fails is sent again with this. Never stored: it lives as long as the step.
  const [ticket, setTicket] = useState<string | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const [spent, setSpent] = useState(0);
  const resend = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    box.current?.focus({ preventScroll: true });
  }, []);

  // Neither the code nor its ticket is any use now, and the button that had
  // the focus went out with them. After the render that lets this one answer.
  useEffect(() => {
    if (spent > 0) resend.current?.focus();
  }, [spent]);

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    // A guess of the wrong length would still spend one of the five attempts
    // the challenge allows, so the form does not let one through.
    if (busy || !(ticket || codeLooksComplete(code))) return;
    setBusy("creating");
    setWrong(null);
    setFailure(null);
    setResent(false);

    let proof = ticket;
    if (proof === null) {
      try {
        proof = await confirmVerification(email, normalizeCode(code));
        setTicket(proof);
      } catch (cause) {
        setWrong(identityErrorMessage(cause));
        setBusy(null);
        box.current?.focus();
        return;
      }
    }

    try {
      await register(email, password, proof, name);
      // `busy` stays: the new session takes this screen away.
    } catch (refused) {
      let cause = refused;
      if (ticket !== null && statusOf(refused) === 403) {
        // Spent by the attempt before this one, whose answer never came. It
        // may well have made the account, and then no code will ever arrive:
        // an address that has one is not sent any.
        try {
          await login(email, password);
          return;
        } catch (denied) {
          if (statusOf(denied) !== 401) cause = denied;
        }
      }
      setFailure(new Error(identityErrorMessage(cause)));
      setBusy(null);
      const status = statusOf(cause);
      if (status !== null && !ticketSurvives(status)) {
        setTicket(null);
        setCode("");
        setSpent((times) => times + 1);
      }
    }
  }

  async function onResend() {
    setBusy("resending");
    setWrong(null);
    setFailure(null);
    setResent(false);
    try {
      await requestVerification(email);
      setTicket(null);
      setCode("");
      setResent(true);
      box.current?.focus();
    } catch (cause) {
      setFailure(new Error(identityErrorMessage(cause)));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="step-in-forward">
      <Button
        variant="quiet"
        className="-mt-2 -ml-2 min-h-11 px-2 py-2 text-xs"
        disabled={busy !== null}
        onClick={onBack}
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        Usar otro correo
      </Button>
      <h1 className="mt-2 font-semibold text-2xl tracking-tight">Revisa tu correo</h1>
      <p className="mt-1.5 text-muted text-sm leading-relaxed">
        Enviamos seis dígitos a <span className="break-words text-text">{email}</span>.
        Vencen en 15 minutos.
      </p>

      <form onSubmit={onSubmit} noValidate className="mt-6 flex flex-col gap-4">
        <Field
          ref={box}
          label="Código"
          icon={KeyRound}
          // `inputMode` and `one-time-code` together are what make a phone
          // offer the code straight from the notification.
          inputMode="numeric"
          autoComplete="one-time-code"
          // Room for the spacing a mail client adds; the value is normalized
          // before it is sent.
          maxLength={12}
          placeholder="000000"
          required
          className="text-center font-mono text-xl tracking-[0.4em]"
          value={code}
          readOnly={ticket !== null}
          hint={ticket ? "Código aceptado. No hace falta otro." : undefined}
          error={wrong}
          onChange={(event) => {
            setCode(event.target.value);
            setWrong(null);
          }}
        />
        <Failure error={failure} />
        <Button
          type="submit"
          full
          disabled={!(ticket || codeLooksComplete(code))}
          busy={busy === "creating" ? "Creando…" : false}
          className="py-3.5"
        >
          Crear cuenta
        </Button>
        <div className="flex min-h-11 flex-wrap items-center justify-center gap-x-3 text-xs">
          <Button
            ref={resend}
            variant="quiet"
            className="min-h-11 px-3 py-2 text-xs"
            disabled={busy === "creating"}
            busy={busy === "resending" ? "Enviando…" : false}
            onClick={() => void onResend()}
          >
            Reenviar código
          </Button>
          <span role="status">
            {resent ? (
              <span className="swap-in flex items-center gap-1.5 text-incoming">
                <Check className="size-3.5" aria-hidden />
                Te enviamos otro
              </span>
            ) : null}
          </span>
        </div>
      </form>
    </div>
  );
}

/**
 * The account is closed, and the one thing left is not in our hands. No button
 * to dismiss it: nothing else here says it, and it goes when somebody signs in.
 */
function DeletedNotice() {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    box.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div ref={box} role="status" tabIndex={-1} className="focus:outline-none">
      <Notice tone="success" icon={Check} title="Tu cuenta está cerrada">
        <p>Borrar tus datos tarda unos 30 minutos. No tienes que esperar aquí.</p>
        <p className="mt-2">
          <strong className="font-medium text-text">
            Falta algo que solo puedes hacer tú:
          </strong>{" "}
          quita el reenvío en tu Gmail, o los correos de tu banco seguirán llegando
          aquí. En Gmail, abre Configuración → «Reenvío y correo POP/IMAP» e
          inhabilítalo. Borra también el filtro que reenvía a Finflow. Te enviamos estos
          pasos por correo.
        </p>
      </Notice>
    </div>
  );
}

/**
 * Says what happened before showing the form again.
 *
 * A session that ran out and a session that was never there look identical
 * once the token is gone, and being dropped at a login form with no
 * explanation reads as the app having lost your work.
 */
function ExpiredNotice({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-xl border border-warn/30 bg-warn/10 p-3.5"
    >
      <Clock3 className="mt-0.5 size-4 shrink-0 text-warn" />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-sm text-warn">Tu sesión expiró</p>
        <p className="mt-0.5 text-muted text-sm">
          Por seguridad cerramos la sesión pasado un tiempo. Entra otra vez para seguir.
        </p>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Cerrar aviso"
        className="press -m-2 grid size-11 shrink-0 place-items-center rounded-lg text-faint hover:text-text"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
