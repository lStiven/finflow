import {
  CalendarRange,
  Coins,
  GitCompareArrows,
  RotateCcw,
  Wallet,
} from "lucide-react";
import { type SubmitEvent, useState } from "react";
import type { Account } from "@/api/queries";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Sheet } from "@/components/ui/Sheet";
import { todayIso } from "@/lib/dates";
import { describeRange, PRESETS, type PresetId } from "@/lib/periods";
import type { View } from "@/reports/shape";
import { dayOrNothing, isInitialView, type ReportSearch } from "@/reports/view";

/**
 * The one row that scopes everything under it, and the way back to where it
 * started.
 *
 * «Volver a este mes» is always there, not only once something changed: what
 * brings somebody back has to be where they looked last time.
 */
export function ReportFilters({
  search,
  view,
  accounts,
  currencies,
  onChange,
  onReset,
}: {
  /** What was chosen last, which may still be loading under it. */
  search: ReportSearch;
  view: View;
  accounts: readonly Account[];
  currencies: readonly string[];
  onChange: (change: Partial<ReportSearch>) => void;
  onReset: () => void;
}) {
  const [dating, setDating] = useState(false);
  const period = search.periodo ?? "mes";

  return (
    <section aria-label="Qué se muestra" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <PeriodSelect
          value={period}
          onChange={(periodo) =>
            periodo === "custom" ? setDating(true) : onChange({ periodo })
          }
        />
        <AccountSelect
          accounts={accounts}
          value={view.accountId}
          onChange={(cuenta) => onChange({ cuenta })}
        />
        <CurrencySelect
          currencies={currencies}
          value={view.currency}
          onChange={(moneda) => onChange({ moneda })}
        />
        {view.month ? (
          <Select
            variant="pill"
            icon={GitCompareArrows}
            label="Comparar"
            value={search.comparar ?? ""}
            onChange={(event) =>
              onChange({
                comparar: event.target.value === "promedio" ? "promedio" : undefined,
              })
            }
            options={[
              { value: "", label: "Contra el mes anterior" },
              { value: "promedio", label: "Contra el promedio de 3 meses" },
            ]}
          />
        ) : null}
      </div>

      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3">
        <p className="text-muted text-sm first-letter:uppercase">
          {describeRange(view.range)}
          {period === "custom" ? (
            <button
              type="button"
              onClick={() => setDating(true)}
              className="ml-1 inline-flex min-h-11 items-center rounded-lg px-2 text-cyan hover:underline"
            >
              Cambiar fechas
            </button>
          ) : null}
        </p>
        <button
          type="button"
          onClick={onReset}
          disabled={isInitialView(search)}
          className="press -mx-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-cyan text-sm hover:underline disabled:cursor-default disabled:text-faint disabled:no-underline"
        >
          <RotateCcw className="size-3.5" aria-hidden />
          Volver a este mes
        </button>
      </div>

      <Sheet open={dating} onClose={() => setDating(false)} title="Elegir fechas">
        <CustomDates
          from={search.from}
          to={search.to}
          onApply={(dates) => {
            setDating(false);
            onChange({ periodo: "custom", ...dates });
          }}
        />
      </Sheet>
    </section>
  );
}

export function PeriodSelect({
  value,
  onChange,
  named,
  only = () => true,
}: {
  value: PresetId | "";
  onChange: (value: PresetId) => void;
  /** What it says when the period is none of the list, «octubre de 2026». */
  named?: string;
  /** Leaves out the periods a screen cannot offer. */
  only?: (id: PresetId) => boolean;
}) {
  const options: { value: string; label: string }[] = PRESETS.filter((entry) =>
    only(entry.id),
  ).map(({ id, label }) => ({ value: id, label }));
  if (named !== undefined) options.unshift({ value: "", label: named });

  return (
    <Select
      variant="pill"
      icon={CalendarRange}
      label="Periodo"
      value={value}
      onChange={(event) => {
        const chosen = PRESETS.find((entry) => entry.id === event.target.value);
        if (chosen) onChange(chosen.id);
      }}
      options={options}
    />
  );
}

/** Only when there is a choice to make: one account is every account. */
export function AccountSelect({
  accounts,
  value,
  onChange,
}: {
  accounts: readonly Account[];
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}) {
  if (accounts.length < 2) return null;

  return (
    <Select
      variant="pill"
      icon={Wallet}
      label="Cuenta"
      placeholder="Todas las cuentas"
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value || undefined)}
      options={accounts.map((account) => ({ value: account.id, label: account.name }))}
    />
  );
}

/**
 * Nothing here converts between currencies, so this switches which one the
 * whole screen reports. It never adds two together.
 */
export function CurrencySelect({
  currencies,
  value,
  onChange,
}: {
  currencies: readonly string[];
  value: string;
  onChange: (value: string) => void;
}) {
  if (currencies.length < 2) return null;

  return (
    <Select
      variant="pill"
      icon={Coins}
      label="Moneda"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      options={currencies.map((code) => ({ value: code, label: code }))}
    />
  );
}

/** Two dates chosen before anything moves, so half a range is never charted. */
function CustomDates({
  from,
  to,
  onApply,
}: {
  from?: string;
  to?: string;
  onApply: (dates: { from: string; to: string }) => void;
}) {
  const today = todayIso();
  const [start, setStart] = useState(from ?? `${today.slice(0, 8)}01`);
  const [end, setEnd] = useState(to ?? today);
  const [wrong, setWrong] = useState<string | null>(null);

  const apply = (event: SubmitEvent) => {
    event.preventDefault();
    if (!dayOrNothing(start) || !dayOrNothing(end)) {
      setWrong("Elige las dos fechas.");
    } else if (start > end) {
      setWrong("La fecha final va después de la inicial.");
    } else {
      onApply({ from: start, to: end });
    }
  };

  return (
    <form onSubmit={apply} className="flex flex-col gap-4" noValidate>
      <Field
        type="date"
        label="Desde"
        max={today}
        value={start}
        onChange={(event) => {
          setStart(event.target.value);
          setWrong(null);
        }}
      />
      <Field
        type="date"
        label="Hasta"
        max={today}
        value={end}
        error={wrong}
        onChange={(event) => {
          setEnd(event.target.value);
          setWrong(null);
        }}
      />
      <Button type="submit" full>
        Ver estas fechas
      </Button>
    </form>
  );
}
