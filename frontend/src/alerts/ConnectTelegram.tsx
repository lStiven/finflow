import { useQuery } from "@tanstack/react-query";
import { Check, Copy, Send } from "lucide-react";
import { useState } from "react";
import { channelState } from "@/alerts/channels";
import { alertChannelsQuery, useCreateAlertChannel } from "@/api/queries";
import { Button } from "@/components/ui/Button";
import { Collapse } from "@/components/ui/Collapse";
import { QrCode } from "@/components/ui/QrCode";
import { Working } from "@/components/ui/Working";
import { useLast } from "@/lib/useLast";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { useCopy } from "@/onboarding/CopyField";

/**
 * Connecting Telegram: one tap, then waiting for «Empezar».
 *
 * Shared by Perfil, Configuración and the alerts guide, so the guide can be
 * done rather than read. The link opens the bot with a single-use token in `?start=`;
 * whoever taps it proves the chat is theirs, so nobody types an id or a
 * code. The token is returned once and lives only here, in React state —
 * `localStorage` would leave a live credential on the device, and the API
 * never returns it again. Lost, another is asked for, which retires it.
 *
 * Confirmation happens inside Telegram, where this page sees nothing, so the
 * channels query polls until the channel turns up verified; whoever renders
 * this stops rendering it at that point.
 */
export function ConnectTelegram({
  variant = "primary",
}: {
  /** `ghost` where connecting is one thing among others on the screen. */
  variant?: "primary" | "ghost";
}) {
  const { data } = useQuery(alertChannelsQuery);
  const create = useCreateAlertChannel();
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The last one, so that it is seen folding away when another is asked for.
  const shown = useLast(link);
  const pending = channelState(data?.channels ?? []) === "pending";

  async function onLink() {
    setLink(null);
    setError(null);
    try {
      const created = await create.mutateAsync();
      setLink(created.link_url);
      window.open(created.link_url, "_blank", "noopener,noreferrer");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Algo salió mal");
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Button
        variant={variant}
        busy={create.isPending ? "Preparando…" : false}
        onClick={() => void onLink()}
      >
        <Send className="size-4" aria-hidden />
        {link || pending ? "Conectar otra vez" : "Conectar Telegram"}
      </Button>

      <Collapse open={link !== null}>
        {shown ? <Waiting key={shown} link={shown} /> : null}
      </Collapse>
      {pending && link === null && !create.isPending ? (
        // A link from an earlier visit: its token is gone from this page,
        // so the honest offer is a fresh one, which retires the old.
        <p className="text-faint text-xs">
          Hay un enlace sin usar de antes. Pulsa «Conectar otra vez» para uno nuevo.
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="text-outgoing text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The link, and the ways to carry it to wherever Telegram is.
 *
 * A computer without Telegram cannot open it at all: the browser fails without
 * telling this page. So there it is also drawn for the phone's camera. A phone
 * cannot read its own screen, and gets only the copy.
 */
function Waiting({ link }: { link: string }) {
  const touch = useMediaQuery("(pointer: coarse)");
  const { state, copy } = useCopy();
  const copied = state === "copied";

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-line bg-ink p-3.5 sm:flex-row sm:items-center">
      {touch ? null : (
        <QrCode
          value={link}
          label="Código QR que abre el bot de Finflow en Telegram"
          className="size-44 shrink-0 self-center"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p role="status" className="flex items-center gap-2 text-sm">
          <Working className="size-4 text-violet" />
          Esperando a que pulses Empezar en Telegram…
        </p>
        {touch ? null : (
          <p className="text-muted text-sm">
            ¿No tienes Telegram en este computador? Escanea el código con la cámara de
            tu teléfono.
          </p>
        )}
        <p className="text-faint text-xs">
          Si no se abrió solo,{" "}
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="text-violet underline underline-offset-2"
          >
            abre el bot aquí
          </a>
          . Sirve una sola vez y vence a los 15 minutos.
        </p>
        <Button
          variant="ghost"
          className="min-h-11 self-start text-xs"
          onClick={() => void copy(link)}
        >
          <span key={state} className="swap-in inline-flex items-center gap-2">
            {copied ? (
              <Check className="size-4 text-incoming" aria-hidden />
            ) : (
              <Copy className="size-4" aria-hidden />
            )}
            {copied ? "Enlace copiado" : "Copiar enlace"}
          </span>
        </Button>
        {state === "failed" ? (
          <p role="alert" className="text-warn text-xs">
            Tu navegador no dejó copiar. Cópialo desde «abre el bot aquí».
          </p>
        ) : null}
        <span role="status" className="sr-only">
          {copied ? "Enlace copiado." : ""}
        </span>
      </div>
    </div>
  );
}
