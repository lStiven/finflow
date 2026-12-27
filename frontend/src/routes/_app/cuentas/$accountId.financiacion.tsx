/**
 * What an investment really earns, cut by cut.
 *
 * Nothing in a bank alert says what a CDT will yield or what is withheld from
 * it, so its terms are asked for here, once, and everything else follows. One
 * with no agreed rate has no formula: its owner states what it is worth.
 */

import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  BookOpen,
  CalendarClock,
  Check,
  ChevronDown,
  Percent,
  Plus,
  RefreshCw,
  Trash2,
  TrendingUp,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import { type ReactNode, type SubmitEvent, useId, useRef, useState } from "react";
import { CutsTable } from "@/accounts/CutsTable";
import {
  CHARGE_BASIS_COPY,
  type ChargeDraft,
  emptyCharge,
  emptyInvestmentDraft,
  type FinancingField,
  type FinancingIssue,
  financingIssue,
  type InvestmentDraft,
  investmentPayload,
  isFinanceable,
  plainInvestment,
  RATE_BASIS_COPY,
  toPercent,
  validateInvestmentDraft,
} from "@/accounts/financing";
import { kindCopy } from "@/accounts/kinds";
import {
  type Account,
  accountQuery,
  type ChargeAmount,
  type Financing,
  financialCatalogQuery,
  financingQuery,
  type RateBasis,
  useAccrue,
  useClearFinancing,
  useRevalue,
  useSetInvestmentTerms,
} from "@/api/queries";
import { CountUpMoney } from "@/components/CountUpMoney";
import { Money } from "@/components/Money";
import { PageHeader, type PageHelp } from "@/components/PageHeader";
import { AmountField } from "@/components/ui/AmountField";
import { AskFirst } from "@/components/ui/AskFirst";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Collapse } from "@/components/ui/Collapse";
import { Failure } from "@/components/ui/Failure";
import { Field } from "@/components/ui/Field";
import { Said } from "@/components/ui/Said";
import { Select } from "@/components/ui/Select";
import { StatTile } from "@/components/ui/StatTile";
import { Working } from "@/components/ui/Working";
import { decimalOf, formatAmountInput } from "@/lib/amount";
import { cn } from "@/lib/cn";
import { formatIsoDate, todayIso } from "@/lib/dates";
import { focusInvalid } from "@/lib/focusInvalid";
import { isZero, signOf, sumOf } from "@/lib/money";

/** Cuts projected ahead: two years. */
const CUTS = 24;

export const Route = createFileRoute("/_app/cuentas/$accountId/financiacion")({
  loader: async ({ context, params }) => {
    const account = await context.queryClient.ensureQueryData(
      accountQuery(params.accountId),
    );
    // Read with the screen so it does not open on «Calculando…». Only where
    // there are terms: without them the API answers 409. If it fails, the panel
    // says so in its place.
    if (account.investment) {
      await context.queryClient
        .ensureQueryData(financingQuery(params.accountId, CUTS))
        .catch(() => null);
    }
  },
  component: FinancingScreen,
});

function FinancingScreen() {
  const { accountId } = Route.useParams();
  const { data: account } = useSuspenseQuery(accountQuery(accountId));
  const financeable = isFinanceable(account.kind);
  // Saving the terms, or dropping them, swaps the form for the figures or the
  // other way round: what did it is gone, so it is said here.
  const [said, setSaid] = useState({ text: "", count: 0 });
  const say = (text: string) => setSaid(({ count }) => ({ text, count: count + 1 }));

  return (
    <>
      <Link
        to="/cuentas"
        className="-mt-3 mb-3 inline-flex min-h-11 items-center gap-1.5 text-muted text-sm transition-colors hover:text-text"
      >
        <ArrowLeft className="size-3.5" />
        Cuentas
      </Link>

      <div className="mb-8">
        <PageHeader
          title={account.name}
          lead={financeable ? "Lo que esta inversión rinde, mes a mes." : undefined}
          help={financeable ? INVESTMENT_HELP : undefined}
        />
      </div>

      {said.count > 0 ? (
        <div className="mb-6">
          <Said key={said.count} title={said.text} />
        </div>
      ) : null}

      {financeable ? (
        <InvestmentPanel account={account} say={say} />
      ) : (
        <NotFinanceable account={account} />
      )}
    </>
  );
}

const INVESTMENT_HELP: PageHelp = {
  id: "financiacion-inversion",
  points: [
    "En cada corte se abona el rendimiento y se descuenta la retención.",
    "Si no tiene tasa fija, escribes tú cuánto vale hoy.",
    "Su valor sí suma a tu patrimonio.",
  ],
};

/**
 * The honest answer for a card, which is the kind most likely to land here.
 *
 * A credit card does charge interest, and it is deliberately not computed:
 * the interest falls on whatever part of the statement went unpaid, which
 * nothing in this app knows. Somebody who pays theirs in full owes nothing,
 * and inventing a month of interest for them would be worse than saying so.
 */
function NotFinanceable({ account }: { account: Account }) {
  const copy = kindCopy(account.kind, account.kind);

  return (
    <Card glow="none" className="flex flex-col gap-3">
      <p className="font-medium">Esta cuenta no lleva intereses calculados</p>
      <p className="text-muted text-sm leading-relaxed">
        Solo las inversiones tienen una fórmula que Finflow pueda seguir mes a mes.{" "}
        {copy.label} no: lo que {account.category === "liability" ? "debes" : "tienes"}{" "}
        es exactamente la suma de sus movimientos.
      </p>
      {account.kind === "credit_card" ? (
        <p className="text-faint text-xs leading-relaxed">
          Con la tarjeta de crédito los intereses dependen de cuánto del extracto
          dejaste sin pagar, y eso no llega en ninguna alerta. Si te cobran intereses,
          regístralos como un movimiento a mano.
        </p>
      ) : null}
      <Link
        to="/cuentas"
        className="inline-flex min-h-11 items-center self-start text-cyan text-sm"
      >
        Volver a cuentas
      </Link>
    </Card>
  );
}

type Say = (text: string) => void;

/**
 * The button that turns a closed month into rows.
 *
 * Safe to press twice, unlike almost everything else that writes: each charge
 * is identified by its account and its period, so a second press lands on a
 * key the ledger already holds. That is why it is a plain button with no
 * confirmation — and why the answer says how many it skipped rather than
 * pretending it did nothing.
 */
function AccrueCard({ account, due }: { account: Account; due: number }) {
  const accrue = useAccrue(account.id);
  const posted = accrue.data?.posted.length ?? 0;
  // How many were waiting when it was pressed: by the time it answers, none is.
  const [cuts, setCuts] = useState(0);

  return (
    <Card glow="none" lift={false} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-medium">Rendimientos y retenciones del mes</p>
          <p className="mt-1 max-w-lg text-muted text-sm">
            Cada corte queda como movimientos: el rendimiento y lo que te retengan.
          </p>
          <p className="mt-2 text-faint text-xs">
            {account.accrued_through == null
              ? "Todavía no se ha abonado ningún periodo."
              : `Abonado hasta el ${formatIsoDate(account.accrued_through)}.`}
          </p>

          {/* The one thing that makes every figure above too low, said where
              the button that fixes it already is. Prorating those months into
              the "intereses corridos" line instead would put six months under
              a label that reads as a few days — and understate them, because
              they compound. */}
          {due > 0 ? (
            <p className="mt-2 flex items-start gap-2 text-accent text-xs leading-relaxed">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              {due === 1
                ? "Hay un corte sin abonar, así que el valor de arriba está por debajo de lo real."
                : `Hay ${due} cortes sin abonar, así que el valor de arriba está por debajo de lo real.`}
            </p>
          ) : null}
        </div>

        <Button
          onClick={() => {
            setCuts(due);
            accrue.mutate();
          }}
          busy={accrue.isPending ? "Actualizando…" : false}
          className="shrink-0"
        >
          <RefreshCw className="size-4" aria-hidden />
          Actualizar
        </Button>
      </div>

      {accrue.isSuccess ? (
        <p
          role="status"
          className="swap-in flex items-center gap-2 text-incoming text-sm"
        >
          <Check className="size-3.5 shrink-0" aria-hidden />
          {posted === 0
            ? (accrue.data?.reason ?? "Ya estaba al día.")
            : accruedLine(cuts, posted)}
        </p>
      ) : null}
      <Failure error={accrue.error} />
    </Card>
  );
}

function accruedLine(cuts: number, posted: number): string {
  const rows = `${posted} ${posted === 1 ? "movimiento" : "movimientos"}`;
  return cuts > 0
    ? `Al día: ${cuts} ${cuts === 1 ? "corte" : "cortes"}, ${rows}.`
    : `Al día: ${rows}.`;
}

function figure(amount: string, account: Account, tint = "text-muted") {
  return (
    <Money
      amount={amount}
      currency={account.currency}
      size="sm"
      className={cn("text-sm", tint)}
    />
  );
}

function Total({
  label,
  account,
  children,
}: {
  label: string;
  account: Account;
  children: string;
}) {
  return (
    <div>
      <dt className="text-muted text-xs">{label}</dt>
      <dd className="mt-0.5">
        <Money amount={children} currency={account.currency} size="sm" />
      </dd>
    </div>
  );
}

/** Every charge of the row, added up and named. */
function ChargesCell({
  charges,
  currency,
}: {
  charges: ChargeAmount[];
  currency: string;
}) {
  const total = sumOf(charges.map((charge) => charge.amount));

  if (charges.length === 0 || total === null) {
    return <span className="text-faint text-sm">—</span>;
  }

  return (
    <span title={charges.map((charge) => charge.name).join(" · ")}>
      <Money
        amount={total}
        currency={currency}
        size="sm"
        className="text-muted text-sm"
      />
    </span>
  );
}

/* ------------------------------------------------------------ inversiones */

function InvestmentPanel({ account, say }: { account: Account; say: Say }) {
  const terms = account.investment ?? null;
  const financing = useQuery({
    ...financingQuery(account.id, CUTS),
    enabled: terms !== null,
  });

  const saved = () => say("Condiciones guardadas.");

  if (terms === null) return <InvestmentForm account={account} onSaved={saved} />;
  if (financing.data === undefined) return <Waiting financing={financing} />;

  return (
    <div className="flex flex-col gap-6">
      <InvestmentFigures account={account} financing={financing.data} />
      {terms.rate === null ? (
        <RevalueCard account={account} />
      ) : (
        <AccrueCard account={account} due={financing.data.periods_due} />
      )}
      <Projection financing={financing.data} account={account} />
      <TermsSummary account={account} />
      <FoldedForm summary="Corregir las condiciones de la inversión">
        {(close) => (
          <InvestmentForm
            account={account}
            compact
            onSaved={() => {
              close();
              saved();
            }}
          />
        )}
      </FoldedForm>
      <ClearRow
        account={account}
        onCleared={() => say("Ya no se calculan intereses en esta cuenta.")}
      />
      <GuideLink />
    </div>
  );
}

function InvestmentFigures({
  account,
  financing,
}: {
  account: Account;
  financing: Financing;
}) {
  const performance = financing.performance;
  const gained = performance === null ? 0 : signOf(performance.earned);
  const nextReturn = financing.projection?.periods[0];
  const terms = account.investment ?? null;
  const stated = terms?.rate == null;
  const matured = terms?.matures_on != null && terms.matures_on <= financing.as_of;

  return (
    <section aria-label="Tu inversión" className="grid gap-3 sm:grid-cols-3">
      <StatTile label="Vale hoy" icon={Wallet} hue="cyan">
        <CountUpMoney
          amount={account.balance}
          from={account.balance}
          currency={account.currency}
          tone="positive"
        />
      </StatTile>

      <StatTile
        label="Llevas ganado"
        icon={TrendingUp}
        hue={gained < 0 ? "accent" : "green"}
        caption={
          performance === null ? undefined : isZero(performance.contributed) ? (
            <span className="text-faint">
              Desde que la registraste. Ya descontados retenciones y comisiones.
            </span>
          ) : (
            <span className="text-faint">
              Sobre{" "}
              <Money
                amount={performance.contributed}
                currency={account.currency}
                size="sm"
                className="text-text text-xs"
              />{" "}
              que has aportado. Ya descontados retenciones y comisiones.
            </span>
          )
        }
      >
        {performance === null ? (
          <p className="text-muted">—</p>
        ) : (
          <Money
            amount={performance.earned}
            currency={account.currency}
            signed
            tone={gained < 0 ? "negative" : "positive"}
          />
        )}
      </StatTile>

      <StatTile
        label={stated ? "Valor registrado" : matured ? "Ya venció" : "Próximo abono"}
        icon={CalendarClock}
        hue="violet"
        caption={
          <span className="text-faint">
            {terms?.matures_on
              ? `Vence el ${formatIsoDate(terms.matures_on)}.`
              : `Corte el ${formatIsoDate(financing.next_statement_on)}.`}
          </span>
        }
      >
        {nextReturn === undefined ? (
          <p className="text-muted">
            {stated ? "Lo registras tú" : matured ? "Ya no rinde" : "—"}
          </p>
        ) : (
          <Money
            amount={nextReturn.earned}
            currency={account.currency}
            tone="positive"
          />
        )}
      </StatTile>
    </section>
  );
}

/**
 * The only honest way to value renta variable.
 *
 * Deliberately not the same call as "corregir el saldo" on the accounts
 * screen. That one solves the opening balance backwards so the movements
 * still add up, which is right for a savings account whose history is
 * incomplete — and here it would bury the gain inside the opening balance,
 * leaving a position whose return reads as exactly zero forever.
 */
function RevalueCard({ account }: { account: Account }) {
  const revalue = useRevalue(account.id);
  const form = useRef<HTMLFormElement>(null);
  const [value, setValue] = useState("");
  const [wrong, setWrong] = useState(false);

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (revalue.isPending) return;
    // Zero is a real answer: a position can end up worth nothing.
    const market_value = decimalOf(value);
    setWrong(market_value === null);
    if (market_value === null) {
      focusInvalid(form.current);
      return;
    }

    // `mutate`, not `mutateAsync`: a refusal is shown below, and awaiting it
    // without a catch would also raise it as an unhandled rejection.
    revalue.mutate({ market_value }, { onSuccess: () => setValue("") });
  }

  return (
    <Card glow="none" lift={false} className="flex flex-col gap-4">
      <div>
        <p className="font-medium">¿Cuánto vale hoy?</p>
        <p className="mt-1 max-w-lg text-muted text-sm leading-relaxed">
          Para acciones o fondos cuyo valor cambia solo. La diferencia contra lo que
          Finflow tenía registrado queda como un movimiento de valoración, para que
          puedas ver cuánto ganó o perdió y no se confunda con lo que aportaste.
        </p>
      </div>

      <form
        ref={form}
        noValidate
        onSubmit={onSubmit}
        className="flex max-w-sm flex-col gap-3"
      >
        <AmountField
          label="Valor de hoy"
          placeholder="10.450.000"
          value={value}
          error={
            wrong ? "Escribe cuánto vale hoy. Si ya no vale nada, escribe 0." : null
          }
          onChange={(next) => {
            setValue(next);
            setWrong(false);
          }}
        />
        <Button
          type="submit"
          className="self-start"
          busy={revalue.isPending ? "Registrando…" : false}
        >
          Registrar
        </Button>
      </form>

      {revalue.isSuccess ? (
        <p
          role="status"
          className="swap-in flex items-center gap-2 text-incoming text-sm"
        >
          <Check className="size-3.5 shrink-0" aria-hidden />
          {revalue.data.posted.length === 0
            ? "Ya estaba en ese valor."
            : "Valoración registrada."}
        </p>
      ) : null}
      <Failure error={revalue.error} />
    </Card>
  );
}

function Projection({
  financing,
  account,
}: {
  financing: Financing;
  account: Account;
}) {
  const projection = financing.projection;
  if (projection === null || projection.periods.length === 0) return null;

  return (
    <Card glow="none" lift={false} className="flex flex-col gap-4">
      <div>
        <p className="font-medium">Lo que va a rendir</p>
        <p className="mt-1 text-muted text-sm leading-relaxed">
          A la tasa que registraste, sin contar aportes nuevos.
        </p>
      </div>

      <CutsTable
        rows={projection.periods}
        dayLabel="Corte"
        dayOf={(period) => period.ends_on}
        main={{
          label: "Rendimiento",
          cell: (period) => figure(period.earned, account, "text-incoming"),
        }}
        parts={[
          {
            label: "Retenciones",
            cell: (period) => (
              <ChargesCell charges={period.charges} currency={account.currency} />
            ),
          },
          {
            label: "Queda en",
            cell: (period) => figure(period.closing_balance, account),
          },
        ]}
      />

      <dl className="grid gap-3 border-line border-t pt-4 text-sm sm:grid-cols-3">
        <Total label="Rendimiento del periodo" account={account}>
          {projection.total_earned}
        </Total>
        <Total label="Retenciones y comisiones" account={account}>
          {projection.total_charges}
        </Total>
        <Total label="Quedaría en" account={account}>
          {projection.value_at_end}
        </Total>
      </dl>
    </Card>
  );
}

/* ------------------------------------------------------------ condiciones */

/** What was declared, in the words the bank used, so it can be checked. */
function TermsSummary({ account }: { account: Account }) {
  const investment = account.investment ?? null;
  const rate = investment?.rate ?? null;
  const charges = investment?.charges ?? [];

  return (
    <Card glow="none" lift={false} className="flex flex-col gap-4">
      <p className="font-medium">Lo que registraste</p>

      <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {rate === null ? (
          <Detail label="Tasa">Sin tasa: el valor lo registras tú</Detail>
        ) : (
          <Detail label="Tasa">
            {toPercent(rate.value)} % {RATE_BASIS_COPY[rate.basis]?.label ?? rate.basis}
            <span className="mt-0.5 block text-faint text-xs">
              Equivale a {toPercent(rate.monthly)} % mensual ·{" "}
              {toPercent(rate.effective_annual)} % E.A.
            </span>
          </Detail>
        )}

        <Detail label="Fecha de corte">Día {investment?.statement_day}</Detail>

        {investment !== null ? (
          <Detail label="Vencimiento">
            {investment.matures_on === null
              ? "Sin vencimiento"
              : formatIsoDate(investment.matures_on)}
          </Detail>
        ) : null}
      </dl>

      {charges.length > 0 ? (
        <div className="border-line border-t pt-4">
          <p className="text-muted text-xs">Cobros de cada mes</p>
          <ul className="mt-2 flex flex-col gap-2">
            {charges.map((charge) => (
              <li
                key={charge.name}
                className="flex flex-wrap items-baseline gap-x-2 text-sm"
              >
                <span>{charge.name}</span>
                <span className="text-faint text-xs">
                  {charge.rate === null
                    ? `${formatAmountInput(charge.amount ?? "0")} fijos cada mes`
                    : `${toPercent(charge.rate)} % ${
                        CHARGE_BASIS_COPY[charge.basis]?.short ?? charge.basis
                      }`}
                  {charge.charged_to_balance ? "" : " · lo cobran por fuera"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted text-xs">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}

function FoldedForm({
  summary,
  children,
}: {
  summary: string;
  children: (close: () => void) => ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-card border border-line bg-surface">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={id}
        className="press press-wide flex min-h-13 w-full items-center gap-2.5 rounded-card px-5 text-left hover:bg-surface-raised"
      >
        <Percent className="size-3.5 shrink-0 text-faint" aria-hidden />
        <span className="min-w-0 flex-1 text-muted text-sm">{summary}</span>
        <ChevronDown
          aria-hidden
          className={cn(
            "chevron-turn size-3.5 shrink-0 text-faint",
            open && "rotate-180",
          )}
        />
      </button>
      <Collapse id={id} open={open}>
        <div className="border-line border-t p-5">{children(() => setOpen(false))}</div>
      </Collapse>
    </div>
  );
}

function ClearRow({ account, onCleared }: { account: Account; onCleared: () => void }) {
  const clear = useClearFinancing(account.id);

  return (
    <AskFirst
      tone="warn"
      label={
        <>
          <Trash2 className="size-3.5" aria-hidden />
          Dejar de calcular intereses
        </>
      }
      question="¿Dejar de calcular intereses?"
      yes="Sí, dejar de calcularlos"
      working="Quitando…"
      onYes={async () => {
        await clear.mutateAsync();
        onCleared();
      }}
    >
      Se borran las condiciones que escribiste: la tasa, los días y los cobros. Para
      volver a calcularlos tendrías que escribirlas otra vez. Los meses ya cobrados
      quedan como están.
    </AskFirst>
  );
}

function GuideLink() {
  return (
    <Link
      to="/guias/inversiones"
      className="flex min-h-11 items-center gap-2 self-start text-cyan text-sm transition-colors hover:text-text"
    >
      <BookOpen className="size-3.5" />
      Qué significa cada dato que se pide
    </Link>
  );
}

/** Not here yet, or not coming: the second one offers another try. */
function Waiting({
  financing,
}: {
  financing: { error: Error | null; refetch: () => Promise<unknown> };
}) {
  if (financing.error) {
    return (
      <Card glow="none" lift={false} className="flex flex-col items-start gap-3">
        <p className="font-medium">No se pudo calcular</p>
        <Failure error={financing.error} />
        <Button
          variant="ghost"
          className="min-h-11"
          onClick={() => void financing.refetch()}
        >
          <RefreshCw className="size-4" aria-hidden />
          Intentar otra vez
        </Button>
      </Card>
    );
  }

  return (
    <p className="flex items-center gap-2 text-muted text-sm">
      <Working className="size-4" />
      Calculando…
    </p>
  );
}

/* ---------------------------------------------------------------- el form */

function rateBasisOptions(values: string[]): { value: string; label: string }[] {
  return values.map((value) => ({
    value,
    label: RATE_BASIS_COPY[value]?.label ?? value,
  }));
}

function InvestmentForm({
  account,
  compact = false,
  onSaved,
}: {
  account: Account;
  compact?: boolean;
  onSaved: () => void;
}) {
  const { data: catalog } = useSuspenseQuery(financialCatalogQuery);
  const save = useSetInvestmentTerms(account.id);
  const [draft, setDraft] = useState<InvestmentDraft>(() => fromInvestment(account));
  // Only after a failed attempt, and then as it is typed: nobody wants to be
  // corrected half way, nor told of something already put right.
  const [checked, setChecked] = useState(false);
  const plain = plainInvestment(draft);
  const issues = checked ? validateInvestmentDraft(plain) : [];
  const wrong = (field: FinancingField) => financingIssue(issues, field);
  const form = useRef<HTMLFormElement>(null);

  function set<K extends keyof InvestmentDraft>(
    key: K,
    value: InvestmentDraft[K],
  ): void {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    if (validateInvestmentDraft(plain).length > 0) {
      setChecked(true);
      focusInvalid(form.current);
      return;
    }

    // Awaited rather than given a callback: once there are terms this form may
    // be gone, and a callback goes with it. A refusal is shown below.
    void save.mutateAsync(investmentPayload(plain)).then(onSaved, () => undefined);
  }

  return (
    <form ref={form} noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
      {compact ? null : (
        <Card glow="cyan" className="flex flex-col gap-3">
          <p className="font-medium">¿Esta inversión tiene una tasa pactada?</p>
          <p className="text-muted text-sm leading-relaxed">
            Un CDT o una cuenta remunerada sí: con la tasa, Finflow abona los
            rendimientos cada corte y descuenta la retención. Unas acciones o un fondo
            no — ahí el valor lo registras tú cuando quieras, y Finflow guarda la
            diferencia como ganancia o pérdida.
          </p>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Tasa"
          inputMode="decimal"
          placeholder="10.5"
          hint="En porcentaje. Déjala vacía si el valor cambia solo (acciones, fondos)."
          value={draft.ratePercent}
          error={wrong("ratePercent")}
          onChange={(event) => set("ratePercent", event.target.value)}
        />
        <Select
          label="¿Cómo está expresada?"
          options={rateBasisOptions(catalog.rate_bases.map((option) => option.value))}
          hint={RATE_BASIS_COPY[draft.rateBasis]?.hint}
          value={draft.rateBasis}
          onChange={(event) => set("rateBasis", event.target.value as RateBasis)}
        />
        <Field
          label="Fecha de apertura"
          type="date"
          value={draft.openedOn}
          error={wrong("openedOn")}
          onChange={(event) => set("openedOn", event.target.value)}
        />
        <Field
          label="Día de corte"
          inputMode="numeric"
          placeholder="10"
          hint="El día en que te abonan los rendimientos."
          value={draft.statementDay}
          error={wrong("statementDay")}
          onChange={(event) => set("statementDay", event.target.value)}
        />
        <Field
          label="Vencimiento"
          type="date"
          hint="Opcional. Un CDT deja de rendir ese día."
          value={draft.maturesOn}
          error={wrong("maturesOn")}
          onChange={(event) => set("maturesOn", event.target.value)}
        />
      </div>

      <Charges
        charges={draft.charges}
        issues={issues}
        currency={account.currency}
        onChange={(charges) => set("charges", charges)}
      />

      <Failure error={save.error} />

      <Button
        type="submit"
        className="self-start"
        busy={save.isPending ? "Guardando…" : false}
      >
        Guardar condiciones
      </Button>
    </form>
  );
}

/** What is taken out of each cut: the withholding, a fee. */
function Charges({
  charges,
  issues,
  currency,
  onChange,
}: {
  charges: ChargeDraft[];
  issues: FinancingIssue[];
  currency: string;
  onChange: (charges: ChargeDraft[]) => void;
}) {
  function update(index: number, patch: Partial<ChargeDraft>): void {
    onChange(
      charges.map((charge, at) => (at === index ? { ...charge, ...patch } : charge)),
    );
  }

  const wrong = (index: number, field: keyof ChargeDraft) =>
    financingIssue(issues, `charges.${index}.${field}`);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="font-medium text-sm">Retenciones y comisiones</p>
        <p className="mt-1 max-w-2xl text-muted text-sm leading-relaxed">
          Lo que te descuentan en cada corte. En un CDT casi siempre es una sola: la
          retención en la fuente, que es un porcentaje de lo que rindió y no del saldo.
        </p>
      </div>

      {charges.map((charge, index) => {
        const copy = CHARGE_BASIS_COPY[charge.basis];

        return (
          <Card
            key={charge.id}
            glow="none"
            lift={false}
            className="flex flex-col gap-4"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Nombre"
                placeholder="Retención en la fuente"
                hint="Como aparece en tu extracto."
                value={charge.name}
                error={wrong(index, "name")}
                onChange={(event) => update(index, { name: event.target.value })}
              />
              <Select
                label="¿Sobre qué se calcula?"
                options={Object.entries(CHARGE_BASIS_COPY)
                  .filter(([value, entry]) => !entry.retired || value === charge.basis)
                  .map(([value, entry]) => ({ value, label: entry.label }))}
                hint={copy?.hint}
                value={charge.basis}
                error={wrong(index, "basis")}
                onChange={(event) =>
                  update(index, {
                    basis: event.target.value as ChargeDraft["basis"],
                  })
                }
              />
              {copy?.needs === "rate" ? (
                <Field
                  label="Porcentaje de cada corte"
                  inputMode="decimal"
                  placeholder="4"
                  value={charge.rate}
                  error={wrong(index, "rate")}
                  onChange={(event) => update(index, { rate: event.target.value })}
                />
              ) : (
                <AmountField
                  label={`Valor mensual (${currency})`}
                  placeholder="18.500"
                  value={charge.amount}
                  error={wrong(index, "amount")}
                  onChange={(amount) => update(index, { amount })}
                />
              )}
            </div>

            <Toggle
              checked={charge.chargedToBalance}
              onChange={(next) => update(index, { chargedToBalance: next })}
              label="Lo descuentan de la inversión"
              hint="Apágalo si te lo debitan de otra cuenta: entonces ya llega como su propio movimiento y descontarlo aquí lo cobraría dos veces."
            />

            <Button
              variant="quiet"
              className="min-h-11 self-start"
              onClick={() => onChange(charges.filter((_, at) => at !== index))}
            >
              <Trash2 className="size-3.5" />
              Quitar
            </Button>
          </Card>
        );
      })}

      <Button
        variant="ghost"
        className="self-start"
        onClick={() => onChange([...charges, emptyCharge()])}
      >
        <Plus className="size-3.5" />
        Agregar un cobro
      </Button>
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-1 size-4 shrink-0 accent-[var(--color-accent)]"
      />
      <span className="min-w-0">
        <span className="block text-sm">{label}</span>
        <span className="mt-0.5 block text-faint text-xs leading-relaxed">{hint}</span>
      </span>
    </label>
  );
}

/* ------------------------------------------------ filling the form back in */

const shownAmount = (stored: string | null) =>
  stored === null ? "" : formatAmountInput(stored);

function fromInvestment(account: Account): InvestmentDraft {
  const terms = account.investment ?? null;
  if (terms === null) {
    return { ...emptyInvestmentDraft(), openedOn: todayIso() };
  }

  return {
    ratePercent: terms.rate === null ? "" : toPercent(terms.rate.value),
    rateBasis: terms.rate?.basis ?? "effective_annual",
    openedOn: terms.opened_on,
    statementDay: String(terms.statement_day),
    maturesOn: terms.matures_on ?? "",
    charges: terms.charges.map((charge) => ({
      ...emptyCharge(),
      name: charge.name,
      basis: charge.basis,
      rate: charge.rate === null ? "" : toPercent(charge.rate),
      amount: shownAmount(charge.amount),
      base: charge.base,
      chargedToBalance: charge.charged_to_balance,
    })),
    accrueFrom: "",
  };
}
