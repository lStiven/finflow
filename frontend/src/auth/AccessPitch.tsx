import { Mail, Sparkles, User, Wallet } from "lucide-react";
import type { ComponentType } from "react";
import type { AccessMode } from "@/auth/access";
import { Logo } from "@/components/Logo";

/**
 * What is said beside the form.
 *
 * Signing in is a return, so it is one line of pitch. Signing up is an
 * arrival, and it spends the space on what happens after the account exists —
 * the part of Finflow nobody guesses.
 */
const PITCH: Record<
  AccessMode,
  {
    panelTitle: string;
    points: {
      icon: ComponentType<{ className?: string }>;
      title: string;
      body: string;
    }[];
  }
> = {
  login: {
    panelTitle: "Tu dinero fluye. Finflow lo entiende.",
    points: [
      {
        icon: Mail,
        title: "Llega un correo del banco",
        body: "Se reenvía solo a tu dirección de Finflow.",
      },
      {
        icon: Sparkles,
        title: "Se lee y se ordena",
        body: "Monto, comercio y cuenta, sin que toques nada.",
      },
      {
        icon: Wallet,
        title: "Tus saldos, al día",
        body: "Lo que entra, lo que sale y lo que queda.",
      },
    ],
  },
  register: {
    panelTitle: "Tres pasos y queda andando.",
    points: [
      {
        icon: User,
        title: "1 · Crea tu cuenta",
        body: "Aquí mismo, en unos segundos.",
      },
      {
        icon: Mail,
        title: "2 · Reenvía el correo de tu banco",
        body: "Te asignamos una dirección propia al terminar.",
      },
      {
        icon: Wallet,
        title: "3 · Listo",
        body: "Cada alerta se vuelve un movimiento en tus cuentas.",
      },
    ],
  },
};

/**
 * The half that is not a form. Hidden on phones, where it would push the
 * fields below the fold to say something nobody came here to read —
 * `AccessSteps` is what carries the registering half of it there instead.
 */
export function AccessPanel({ mode }: { mode: AccessMode }) {
  const copy = PITCH[mode];

  return (
    <section className="hidden lg:block">
      <div className="flex items-center gap-3">
        <Logo className="pulse-ring size-12" />
        <span className="wordmark-lit font-semibold text-3xl tracking-tight">
          Finflow
        </span>
      </div>

      <h2
        key={mode}
        className="rise mt-8 max-w-md font-semibold text-4xl leading-tight tracking-tight"
      >
        {copy.panelTitle}
      </h2>

      <ul key={`${mode}-points`} className="mt-10 flex max-w-md flex-col gap-6">
        {copy.points.map(({ icon: Icon, title, body }, index) => (
          <li
            key={title}
            className="rise flex items-start gap-4"
            style={{ animationDelay: `${80 + index * 90}ms` }}
          >
            <span
              aria-hidden
              className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl border border-line bg-surface"
            >
              <Icon className="size-4 text-cyan" />
            </span>
            <span>
              <span className="block font-medium text-sm">{title}</span>
              <span className="mt-0.5 block text-sm text-text/85">{body}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The three steps again, under the form, on every width the panel is hidden at.
 *
 * `AccessPanel` stays hidden *above* the fields for the reason its own comment
 * gives. But registering is the one mode where the middle step — reenvía el
 * correo de tu banco — is the part of Finflow nobody guesses, and living
 * inside `hidden lg:block` meant it had never once been seen on a phone,
 * which is the browser this is delivered to. So it rides underneath instead:
 * the form keeps the fold and the explanation is a scroll away rather than
 * absent.
 *
 * Only when registering. The login panel is a pitch, and somebody coming back
 * to sign in did not arrive to read one.
 *
 * Renders `PITCH.register.points`, the same array the panel does — one set of
 * words, so the two can never drift into saying different things.
 */
export function AccessSteps({ mode }: { mode: AccessMode }) {
  if (mode !== "register") return null;

  const copy = PITCH.register;

  return (
    <section className="fade-in mt-9 lg:hidden">
      <h2 className="font-medium text-sm">{copy.panelTitle}</h2>

      {/* No list marker: each title already carries its own number. */}
      <ul className="mt-4 flex flex-col gap-4">
        {copy.points.map(({ icon: Icon, title, body }) => (
          <li key={title} className="flex items-start gap-3">
            <span
              aria-hidden
              className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl border border-line bg-surface"
            >
              <Icon className="size-3.5 text-cyan" />
            </span>
            <span className="min-w-0">
              <span className="block font-medium text-sm">{title}</span>
              <span className="mt-0.5 block text-sm text-text/85 leading-relaxed">
                {body}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
