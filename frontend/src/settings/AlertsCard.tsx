import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bell, Check } from "lucide-react";
import { type SubmitEvent, useRef, useState } from "react";
import { ConnectTelegram } from "@/alerts/ConnectTelegram";
import {
  channelState,
  describeChat,
  formatMinimumAmount,
  linkedChannel,
  movementPreference,
  parseMinimumAmount,
  reminderPreference,
  weeklyPreference,
} from "@/alerts/channels";
import {
  type AlertChannel,
  alertChannelsQuery,
  useUpdateAlertPreference,
} from "@/api/queries";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Collapse } from "@/components/ui/Collapse";
import { Failure } from "@/components/ui/Failure";
import { Field } from "@/components/ui/Field";
import { SwitchRow } from "@/components/ui/SwitchRow";
import { useLast } from "@/lib/useLast";

/**
 * Which alerts are sent, and from what amount.
 *
 * The preferences belong to the channel, so without a Telegram there is
 * nowhere to keep them: the card says so and offers to connect one, rather
 * than showing switches that save nothing. Which chat it is stays in Perfil.
 */
export function AlertsCard() {
  const { data, error } = useQuery(alertChannelsQuery);

  const channels = data?.channels ?? [];
  const linked =
    channelState(channels) === "linked" ? linkedChannel(channels) : undefined;
  // The last one there was, so its settings can be seen folding away.
  const last = useLast(linked);

  return (
    <Card lift={false} className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl border border-line bg-ink"
        >
          <Bell className="size-4 text-violet" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-medium">Qué te avisamos por Telegram</h2>
          <p className="mt-1 text-faint text-xs leading-relaxed">
            La campana de la app lo recibe todo siempre, elijas lo que elijas aquí.{" "}
            <Link to="/guias/avisos" className="text-cyan underline underline-offset-2">
              Cómo funciona
            </Link>
          </p>
        </div>
      </div>

      {data ? (
        // Together, so the one that is folded away leaves no gap behind it.
        <div>
          <Collapse open={linked !== undefined}>
            {last ? <Preferences key={last.channel_id} channel={last} /> : null}
          </Collapse>
          <Collapse open={linked === undefined}>
            <div className="flex flex-col gap-4">
              <p className="text-muted text-sm">
                No tienes Telegram conectado, así que no hay nada que elegir todavía.
                Conéctalo y aquí mismo decides qué te llega.
              </p>
              <ConnectTelegram />
            </div>
          </Collapse>
        </div>
      ) : (
        <Failure error={error} />
      )}
    </Card>
  );
}

type Saving = "movement" | "weekly" | "reminder" | "minimum";

function Preferences({ channel }: { channel: AlertChannel }) {
  const update = useUpdateAlertPreference();
  const preference = movementPreference(channel);
  const weekly = weeklyPreference(channel);
  const movementOn = preference?.enabled ?? true;
  const weeklyOn = weekly?.enabled ?? true;
  const reminderOn = reminderPreference(channel)?.enabled ?? true;

  const stored = formatMinimumAmount(preference);
  const [draft, setDraft] = useState<string | null>(null);
  const [wrongMinimum, setWrongMinimum] = useState<string | null>(null);
  const [saving, setSaving] = useState<Saving | null>(null);
  const [told, setTold] = useState<string | null>(null);
  // Every write here reports its own failure. Believing something that did
  // not happen is the bad one: the person walks away thinking the alerts
  // stopped, and they keep arriving.
  const [failure, setFailure] = useState<Error | null>(null);

  const status = useRef<HTMLParagraphElement>(null);

  const minimum = draft ?? stored;
  const minimumChanged = minimum.trim() !== stored;

  async function save(
    what: Saving,
    body: Parameters<typeof update.mutateAsync>[0]["body"],
    done: string,
  ): Promise<boolean> {
    setSaving(what);
    setFailure(null);
    setTold(null);
    try {
      await update.mutateAsync({ channelId: channel.channel_id, body });
      setTold(done);
      return true;
    } catch (cause) {
      setFailure(cause instanceof Error ? cause : new Error("Algo salió mal"));
      return false;
    } finally {
      setSaving(null);
    }
  }

  async function onSaveMinimum(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !minimumChanged) return;
    const parsed = parseMinimumAmount(minimum);
    if (parsed === undefined) {
      setWrongMinimum("Escribe una cifra, por ejemplo 20.000.");
      return;
    }
    const saved = await save(
      "minimum",
      {
        alert_type: "movement",
        enabled: movementOn,
        minimum_amount: parsed,
        minimum_currency: "COP",
      },
      parsed === null ? "Te avisamos de todos los montos." : "Mínimo guardado.",
    );
    if (saved) {
      setDraft(null);
      // The button folds away now that nothing is left to save.
      status.current?.focus({ preventScroll: true });
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted text-sm">
        Te escribimos a <span className="text-text">{describeChat(channel)}</span>. Lo
        cambias en{" "}
        <Link to="/perfil" className="text-cyan underline underline-offset-2">
          Perfil
        </Link>
        .
      </p>

      <SwitchRow
        title="Movimientos"
        hint="Cada gasto y cada ingreso que entre."
        on={movementOn}
        busy={saving === "movement"}
        disabled={saving !== null}
        onChange={(enabled) =>
          void save(
            "movement",
            {
              alert_type: "movement",
              enabled,
              minimum_amount: preference?.minimum_amount ?? null,
              minimum_currency: preference?.minimum_currency ?? "COP",
            },
            enabled
              ? "Te avisamos de cada movimiento."
              : "Ya no te avisamos de los movimientos.",
          )
        }
      />
      <SwitchRow
        title="Resumen de la semana"
        hint="Los lunes: cuánto gastaste, contra tu semana normal."
        on={weeklyOn}
        busy={saving === "weekly"}
        disabled={saving !== null}
        onChange={(enabled) =>
          void save(
            "weekly",
            {
              alert_type: "weekly_summary",
              enabled,
              minimum_amount: null,
              minimum_currency: "COP",
            },
            enabled
              ? "Te enviamos el resumen cada lunes."
              : "Ya no te enviamos el resumen de la semana.",
          )
        }
      />

      <SwitchRow
        title="Facturas"
        hint="El día antes de cada cobro que declaraste."
        on={reminderOn}
        busy={saving === "reminder"}
        disabled={saving !== null}
        onChange={(enabled) =>
          void save(
            "reminder",
            {
              alert_type: "bill_reminder",
              enabled,
              minimum_amount: null,
              minimum_currency: "COP",
            },
            enabled
              ? "Te avisamos el día antes de cada cobro."
              : "Ya no te avisamos antes de los cobros.",
          )
        }
      />

      <Failure error={failure} />

      {/* Only of use while there is something to announce. */}
      <Collapse open={movementOn}>
        <form onSubmit={onSaveMinimum} className="flex flex-col gap-3 pt-1">
          <Field
            label="No avisar por debajo de"
            icon={Bell}
            inputMode="numeric"
            placeholder="20.000"
            hint="Vacío, te avisa de todo."
            value={minimum}
            error={wrongMinimum}
            onChange={(event) => {
              setDraft(event.target.value);
              setWrongMinimum(null);
              setTold(null);
            }}
          />
          <Collapse open={minimumChanged || saving === "minimum"}>
            <Button
              type="submit"
              variant="ghost"
              busy={saving === "minimum" ? "Guardando…" : false}
            >
              Guardar mínimo
            </Button>
          </Collapse>
        </form>
      </Collapse>

      <p
        ref={status}
        role="status"
        tabIndex={-1}
        className="min-h-5 text-incoming text-sm focus:outline-none"
      >
        {told ? (
          <span key={told} className="swap-in flex items-center gap-1.5">
            <Check className="size-4 shrink-0" aria-hidden />
            {told}
          </span>
        ) : null}
      </p>
    </div>
  );
}
