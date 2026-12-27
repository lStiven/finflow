import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Send, ShieldCheck, Unlink } from "lucide-react";
import { useState } from "react";
import { ConnectTelegram } from "@/alerts/ConnectTelegram";
import { channelState, describeChat, linkedChannel } from "@/alerts/channels";
import {
  type AlertChannel,
  alertChannelsQuery,
  useDeleteAlertChannel,
} from "@/api/queries";
import { AskFirst } from "@/components/ui/AskFirst";
import { Card } from "@/components/ui/Card";
import { Collapse } from "@/components/ui/Collapse";
import { Failure } from "@/components/ui/Failure";
import { Said } from "@/components/ui/Said";
import { useLast } from "@/lib/useLast";

/**
 * Which Telegram the alerts go to: connecting it, and letting it go. What it is
 * told is chosen in Configuración.
 *
 * Confirming happens inside Telegram, where this screen sees nothing, so the
 * channels query keeps asking until the chat turns up, and stops there.
 */
export function TelegramCard() {
  const { data, error } = useQuery(alertChannelsQuery);
  const [unlinked, setUnlinked] = useState(false);

  const channels = data?.channels ?? [];
  const linked =
    channelState(channels) === "linked" ? linkedChannel(channels) : undefined;
  // The last one there was, so it can be seen folding away.
  const last = useLast(linked);

  return (
    <Card lift={false} className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl border border-line bg-ink"
        >
          <Send className="size-4 text-violet" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-medium">Avisos por Telegram</h2>
          <p className="mt-1 text-faint text-xs leading-relaxed">
            Cada movimiento te llega al teléfono segundos después, sin abrir la app.{" "}
            <Link to="/guias/avisos" className="text-cyan underline underline-offset-2">
              Cómo funciona
            </Link>
          </p>
        </div>
        {linked ? (
          <span className="swap-in flex shrink-0 items-center gap-1.5 text-incoming text-xs">
            <ShieldCheck className="size-4" aria-hidden />
            Conectado
          </span>
        ) : null}
      </div>

      {unlinked && !linked ? (
        <Said title="Telegram desvinculado">
          Ya no te llega ningún aviso ahí. Puedes conectarlo otra vez cuando quieras.
        </Said>
      ) : null}

      {data ? (
        // Together, so the one that is folded away leaves no gap behind it.
        <div>
          <Collapse open={linked !== undefined}>
            {last ? (
              <Linked
                key={last.channel_id}
                channel={last}
                onUnlinked={() => setUnlinked(true)}
              />
            ) : null}
          </Collapse>
          <Collapse open={linked === undefined}>
            <ConnectTelegram variant="ghost" />
          </Collapse>
        </div>
      ) : (
        <Failure error={error} />
      )}
    </Card>
  );
}

function Linked({
  channel,
  onUnlinked,
}: {
  channel: AlertChannel;
  onUnlinked: () => void;
}) {
  const remove = useDeleteAlertChannel();

  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted text-sm">
        Te escribimos a <span className="text-text">{describeChat(channel)}</span>.
      </p>

      <Link
        to="/configuracion"
        className="-my-2 inline-flex min-h-11 items-center gap-1.5 self-start text-cyan text-sm hover:text-text"
      >
        Elegir qué te avisa
        <ArrowRight className="size-3.5" aria-hidden />
      </Link>

      <div className="border-line border-t pt-3">
        <AskFirst
          label={
            <>
              <Unlink className="size-4" aria-hidden />
              Desvincular Telegram
            </>
          }
          className="-ml-4 text-sm"
          question="¿Desvincular Telegram?"
          yes="Sí, desvincular"
          working="Desvinculando…"
          onYes={async () => {
            await remove.mutateAsync(channel.channel_id);
            onUnlinked();
          }}
        >
          <p>
            No te llegará ningún aviso más a ese chat. Lo que ya te enviamos se queda
            ahí, y dentro de la app los avisos siguen igual.
          </p>
        </AskFirst>
      </div>
    </div>
  );
}
