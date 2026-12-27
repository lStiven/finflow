import { Link } from "@tanstack/react-router";
import { KeyRound, Trash2 } from "lucide-react";
import { type SubmitEvent, useRef, useState } from "react";
import { ApiError } from "@/api/client";
import { useAuth } from "@/auth/AuthContext";
import { identityErrorMessage } from "@/auth/errors";
import { Button } from "@/components/ui/Button";
import { Failure } from "@/components/ui/Failure";
import { Field } from "@/components/ui/Field";
import { FoldCard } from "@/components/ui/FoldCard";

const GOES = [
  "Tus cuentas, movimientos, facturas, presupuestos, comercios y categorías.",
  "Los correos de tu banco que recibimos, y tu dirección de reenvío.",
  "Tu conexión con Telegram y tus avisos.",
  "Tu usuario. Cuando termine, podrás registrarte con el mismo correo, desde cero.",
];

const STAYS = [
  "Las copias de seguridad, hasta 35 días.",
  "Los correos, 30 días en la papelera de nuestro buzón.",
  "Los mensajes que ya te mandamos a Telegram: están en tu chat y solo tú puedes borrarlos.",
];

/**
 * Deleting the account, folded at the bottom of the screen.
 *
 * It says what goes and also what does not, because "se borra todo" would not
 * be true. The password is the confirmation: a session left open on somebody's
 * desk must not be enough. There is no second question after it.
 */
export function DeleteAccountCard() {
  const { deleteAccount } = useAuth();

  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [wrong, setWrong] = useState<string | null>(null);
  const [failure, setFailure] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLInputElement>(null);

  function point(message: string) {
    setWrong(message);
    box.current?.focus();
  }

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setWrong(null);
    setFailure(null);

    if (password === "") {
      point("Escribe tu contraseña.");
      return;
    }

    setBusy(true);
    try {
      await deleteAccount(password);
      // `busy` stays: with the session gone, the guard takes this screen away.
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 403) {
        point("Esa no es tu contraseña.");
        box.current?.select();
      } else {
        setFailure(new Error(identityErrorMessage(cause)));
      }
      setBusy(false);
    }
  }

  return (
    <FoldCard
      icon={Trash2}
      title="Borrar mi cuenta"
      hint="Qué se borra, y qué conviene guardar antes."
      open={open}
      onToggle={(next) => {
        setOpen(next);
        // A password half typed does not wait behind a closed card.
        if (!next) {
          setPassword("");
          setWrong(null);
          setFailure(null);
        }
      }}
    >
      <p className="text-sm">
        <strong className="font-medium">No se puede deshacer.</strong>{" "}
        <span className="text-muted">
          Tu cuenta se cierra al instante y tus datos se borran en unos 30 minutos. Te
          enviaremos un correo con lo que te queda por hacer.
        </span>
      </p>

      <Listed title="Se borra" items={GOES} />
      <Listed title="Tarda más, o no depende de nosotros" items={STAYS} />

      <p className="text-muted text-sm leading-relaxed">
        Si quieres guardar algo,{" "}
        <Link
          to="/transacciones"
          className="text-cyan underline underline-offset-2 hover:text-text"
        >
          exporta tus movimientos
        </Link>{" "}
        antes. El archivo trae solo eso: ni facturas, ni presupuestos, ni comercios.
      </p>

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <Field
          ref={box}
          label="Tu contraseña"
          icon={KeyRound}
          type="password"
          autoComplete="current-password"
          value={password}
          error={wrong}
          onChange={(event) => {
            setPassword(event.target.value);
            setWrong(null);
          }}
        />
        <Failure error={failure} />
        <Button
          type="submit"
          variant="ghost"
          className="self-start border-outgoing/40 text-outgoing hover:bg-outgoing/10"
          busy={busy ? "Cerrando tu cuenta…" : false}
        >
          Borrar mi cuenta para siempre
        </Button>
      </form>
    </FoldCard>
  );
}

function Listed({ title, items }: { title: string; items: readonly string[] }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-medium text-sm">{title}</h3>
      <ul className="flex list-disc flex-col gap-1.5 pl-5 text-muted text-sm leading-relaxed marker:text-faint">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}
