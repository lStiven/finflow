/**
 * What a credit really costs, and what an investment really earns.
 *
 * This screen exists because a ledger alone lies about a loan. Somebody owing
 * 60 000 000 who pays 2 000 000 does not then owe 58 000 000: the month
 * charged interest on what was owed and the bank added the insurance the
 * credit carries, and only what survived those reduced the debt. Nothing in a
 * bank alert says any of that — an alert says a payment was made, never what
 * the payment was made of — so it is asked for here, once, and everything
 * else follows from it.
 *
 * The three things it has to answer, in this order:
 *
 * 1. **¿Cuánto debo hoy de verdad?** The balance plus the days since the cut
 *    that nobody has been charged for yet.
 * 2. **¿De qué se compone mi cuota?** The table, where the only column that
 *    matters is the one that actually lowers the debt.
 * 3. **¿Qué me están cobrando aparte?** Each insurance by name, because they
 *    are the part nobody reads and the part that makes a 19 % credit cost 23.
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
  Scale,
  Trash2,
  TrendingUp,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import { type ReactNode, type SubmitEvent, useId, useRef, useState } from "react";
import { CutsTable } from "@/accounts/CutsTable";
import {
  AMORTIZATION_COPY,
  CHARGE_BASIS_COPY,
  type ChargeDraft,
  emptyCharge,
  emptyInvestmentDraft,
  emptyLoanDraft,
  type FinancingField,
  type FinancingIssue,
  financingIssue,
  type InvestmentDraft,
  investmentPayload,
  isFinanceable,
  type LoanDraft,
  loanPayload,
  plainInvestment,
  plainLoan,
  RATE_BASIS_COPY,
  toPercent,
  validateInvestmentDraft,
  validateLoanDraft,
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
  useSetLoanTerms,
} from "@/api/queries";
import { CountUpMoney } from "@/components/CountUpMoney";
import { Money } from "@/components/Money";
import { PageHeader, type PageHelp } from "@/components/PageHeader";
import { AmountField } from "@/components/ui/AmountField";
import { AskFirst } from "@/components/ui/AskFirst";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Collapse } from "@/components/ui/Collapse";
import { Explain } from "@/components/ui/Explain";
import { Failure } from "@/components/ui/Failure";
import { Field } from "@/components/ui/Field";
import { Said } from "@/components/ui/Said";
import { Select } from "@/components/ui/Select";
import { StatTile } from "@/components/ui/StatTile";
import { Working } from "@/components/ui/Working";
import { storyOf } from "@/guides/stories";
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
    if (account.loan || account.investment) {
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
  const shape = isFinanceable(account.kind);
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
          lead={
            shape === "loan"
              ? "Lo que este crédito cuesta de verdad, mes a mes."
              : shape === "investment"
                ? "Lo que esta inversión rinde, mes a mes."
                : undefined
          }
          help={
            shape === "loan"
              ? LOAN_HELP
              : shape === "investment"
                ? INVESTMENT_HELP
                : undefined
          }
        />
      </div>

      {said.count > 0 ? (
        <div className="mb-6">
          <Said key={said.count} title={said.text} />
        </div>
      ) : null}

      {shape === null ? <NotFinanceable account={account} /> : null}
      {shape === "loan" ? <LoanPanel account={account} say={say} /> : null}
      {shape === "investment" ? <InvestmentPanel account={account} say={say} /> : null}
    </>
  );
}

const LOAN_HELP: PageHelp = {
  id: "financiacion-credito",
  story: storyOf("cuota"),
  points: [
    "Cada cuota paga primero intereses y seguros; solo el resto baja la deuda.",
    "«Actualizar» registra como movimientos los cortes que falten.",
    "No suma a tu patrimonio: el gasto es la cuota que sale de tu cuenta.",
  ],
};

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
        Solo los préstamos, las hipotecas y las inversiones tienen una fórmula que
        Finflow pueda seguir mes a mes. {copy.label} no: lo que{" "}
        {account.category === "liability" ? "debes" : "tienes"} es exactamente la suma
        de sus movimientos.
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

/* -------------------------------------------------------------- préstamos */

type Say = (text: string) => void;

function LoanPanel({ account, say }: { account: Account; say: Say }) {
  // A plain query, not a suspense one: failing costs these figures, and not the
  // way to correct what was declared.
  const terms = account.loan ?? null;
  const financing = useQuery({
    ...financingQuery(account.id, CUTS),
    enabled: terms !== null,
  });

  const saved = () => say("Condiciones guardadas.");

  if (terms === null) return <LoanForm account={account} onSaved={saved} />;
  if (financing.data === undefined) return <Waiting financing={financing} />;

  return (
    <div className="flex flex-col gap-6">
      <LoanFigures account={account} financing={financing.data} />
      <AccrueCard account={account} due={financing.data.periods_due} shape="loan" />
      <Schedule financing={financing.data} account={account} />
      <TermsSummary account={account} />
      <FoldedForm summary="Corregir las condiciones del crédito">
        {(close) => (
          <LoanForm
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

/**
 * The three numbers somebody came here for.
 *
 * `payoff` is the one that does not exist anywhere else: the balance plus the
 * days since the cut that have accrued and not yet been charged. It is what
 * cancelling today would take, and it is always larger than the balance the
 * accounts screen shows — which is why it says so out loud.
 */
function LoanFigures({
  account,
  financing,
}: {
  account: Account;
  financing: Financing;
}) {
  const next = financing.schedule?.payments[0];

  return (
    <>
      <section aria-label="Tu deuda hoy" className="grid gap-3 sm:grid-cols-3">
        <StatTile
          label="Saldo registrado"
          icon={Wallet}
          hue="accent"
          caption={
            <span className="text-faint">
              Fuera de tu patrimonio, a propósito: esto lo sigues, no lo suma Finflow.
            </span>
          }
        >
          <CountUpMoney
            amount={account.balance}
            from={account.balance}
            currency={account.currency}
            tone="negative"
          />
        </StatTile>

        <StatTile
          label={
            <Explain about="«Para cancelarlo hoy»" title="Para cancelarlo hoy">
              Es el saldo registrado más los intereses de los días que van desde el
              último corte: el banco todavía no los ha cobrado, pero los pediría.
            </Explain>
          }
          icon={Scale}
          hue="violet"
          caption={
            isZero(financing.pending_interest) ? (
              <span className="text-faint">Sin intereses pendientes de cobrar.</span>
            ) : (
              <span className="text-faint">
                Incluye{" "}
                <Money
                  amount={financing.pending_interest}
                  currency={account.currency}
                  size="sm"
                  className="text-text text-xs"
                />{" "}
                de intereses corridos desde el último corte.
              </span>
            )
          }
        >
          {financing.payoff === null ? (
            <p className="text-muted">Nada pendiente</p>
          ) : (
            <CountUpMoney
              amount={financing.payoff}
              from={financing.payoff}
              currency={account.currency}
              tone="negative"
            />
          )}
        </StatTile>

        <StatTile
          label="Próxima cuota"
          icon={CalendarClock}
          hue="cyan"
          caption={
            financing.next_due_on === null ? undefined : (
              <span className="text-faint">
                Se paga el {formatIsoDate(financing.next_due_on)}. Corte el{" "}
                {formatIsoDate(financing.next_statement_on)}.
              </span>
            )
          }
        >
          {next === undefined ? (
            <p className="text-muted">Sin cuotas pendientes</p>
          ) : (
            <Money amount={next.due} currency={account.currency} />
          )}
        </StatTile>
      </section>

      {financing.schedule?.negatively_amortizing ? (
        <Card glow="accent" className="flex items-start gap-3">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-accent" />
          <div className="text-sm leading-relaxed">
            <p className="font-medium">La cuota no alcanza a cubrir los intereses.</p>
            <p className="mt-1 text-muted">
              Con esta cuota la deuda sube cada mes en vez de bajar, por mucho que la
              pagues. Revisa la cuota o la tasa que registraste.
            </p>
          </div>
        </Card>
      ) : null}
    </>
  );
}

/**
 * The button that turns a closed month into rows.
 *
 * Safe to press twice, unlike almost everything else that writes: each charge
 * is identified by its account and its period, so a second press lands on a
 * key the ledger already holds. That is why it is a plain button with no
 * confirmation — and why the answer says how many it skipped rather than
 * pretending it did nothing.
 */
function AccrueCard({
  account,
  due,
  shape,
}: {
  account: Account;
  due: number;
  shape: "loan" | "investment";
}) {
  const accrue = useAccrue(account.id);
  const posted = accrue.data?.posted.length ?? 0;
  // How many were waiting when it was pressed: by the time it answers, none is.
  const [cuts, setCuts] = useState(0);
  const owed = shape === "loan";

  return (
    <Card glow="none" lift={false} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-medium">
            {owed
              ? "Intereses y seguros del mes"
              : "Rendimientos y retenciones del mes"}
          </p>
          <p className="mt-1 max-w-lg text-muted text-sm">
            {owed
              ? "Cada corte queda como movimientos: los intereses y cada seguro por su nombre."
              : "Cada corte queda como movimientos: el rendimiento y lo que te retengan."}
          </p>
          <p className="mt-2 text-faint text-xs">
            {account.accrued_through == null
              ? owed
                ? "Todavía no se ha cobrado ningún periodo."
                : "Todavía no se ha abonado ningún periodo."
              : `${owed ? "Cobrado" : "Abonado"} hasta el ${formatIsoDate(
                  account.accrued_through,
                )}.`}
          </p>

          {/* The one thing that makes every figure above too low, said where
              the button that fixes it already is. Prorating those months into
              the "intereses corridos" line instead would put six months under
              a label that reads as a few days — and understate them, because
              they compound. */}
          {due > 0 ? (
            <p className="mt-2 flex items-start gap-2 text-accent text-xs leading-relaxed">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              {owed
                ? due === 1
                  ? "Hay un corte sin registrar, así que el saldo de arriba está por debajo de lo real."
                  : `Hay ${due} cortes sin registrar, así que el saldo de arriba está por debajo de lo real.`
                : due === 1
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

/**
 * La tabla de amortización, and the only column anybody should read twice.
 *
 * `Capital` is what actually lowers the debt, and it is the whole reason the
 * table is here: everything else in the row is the month taking what it is
 * owed first.
 */
function Schedule({ financing, account }: { financing: Financing; account: Account }) {
  const schedule = financing.schedule;
  if (schedule === null || schedule.payments.length === 0) return null;

  return (
    <Card glow="none" lift={false} className="flex flex-col gap-4">
      <div>
        <p className="font-medium">De qué se compone cada cuota</p>
        <p className="mt-1 text-muted text-sm leading-relaxed">
          Proyección desde el saldo de hoy, suponiendo que pagas puntual y no abonas de
          más. Solo el <span className="text-text">capital</span> baja la deuda.
        </p>
      </div>

      <CutsTable
        rows={schedule.payments}
        dayLabel="Se paga"
        dayOf={(payment) => payment.due_on}
        main={{
          label: "Cuota",
          cell: (payment) => figure(payment.due, account, "text-text"),
        }}
        parts={[
          {
            label: "Capital",
            cell: (payment) => figure(payment.principal, account, "text-cyan"),
          },
          { label: "Interés", cell: (payment) => figure(payment.interest, account) },
          {
            label: "Seguros",
            cell: (payment) => (
              <ChargesCell charges={payment.charges} currency={account.currency} />
            ),
          },
          {
            label: "Queda debiendo",
            cell: (payment) => figure(payment.closing_balance, account),
          },
        ]}
      />

      <dl className="grid gap-3 border-line border-t pt-4 text-sm sm:grid-cols-3">
        <Total label="Intereses en el periodo" account={account}>
          {schedule.total_interest}
        </Total>
        <Total label="Seguros y cobros" account={account}>
          {schedule.total_charges}
        </Total>
        <div>
          <dt className="text-muted text-xs">Se termina de pagar</dt>
          <dd className="mt-0.5">
            {schedule.settles_on === null
              ? "Después de lo que se ve aquí"
              : formatIsoDate(schedule.settles_on)}
          </dd>
        </div>
      </dl>
    </Card>
  );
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

/** Every charge of the row, named — the part of a cuota nobody reads. */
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
        <AccrueCard
          account={account}
          due={financing.data.periods_due}
          shape="investment"
        />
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
  const loan = account.loan ?? null;
  const investment = account.investment ?? null;
  const rate = loan?.rate ?? investment?.rate ?? null;
  const charges = loan?.charges ?? investment?.charges ?? [];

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

        <Detail label="Fecha de corte">
          Día {loan?.statement_day ?? investment?.statement_day}
        </Detail>

        {loan !== null ? (
          <>
            <Detail label="Día de pago">Día {loan.payment_day}</Detail>
            <Detail label="Plazo">
              {loan.term_months} meses
              <span className="mt-0.5 block text-faint text-xs">
                Desembolsado el {formatIsoDate(loan.disbursed_on)} · termina el{" "}
                {formatIsoDate(loan.matures_on)}
              </span>
            </Detail>
            <Detail label="Forma de pago">
              {AMORTIZATION_COPY[loan.style]?.label ?? loan.style}
            </Detail>
            <Detail label="Cuota">
              {loan.installment === null ? (
                "Calculada por Finflow"
              ) : (
                <>
                  <Money
                    amount={loan.installment}
                    currency={account.currency}
                    size="sm"
                  />
                  <span className="mt-0.5 block text-faint text-xs">
                    {loan.installment_covers_charges
                      ? "Ya incluye los seguros."
                      : "Los seguros se suman aparte."}
                  </span>
                </>
              )}
            </Detail>
          </>
        ) : null}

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
      to="/guias/prestamos-e-inversiones"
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

/**
 * The form, which is the only place the person is asked for anything.
 *
 * Every field carries what it is *for* rather than what it is called: "la
 * tasa que sale en el contrato" beats "tasa", because the failure this form
 * exists to prevent is somebody typing a number in the wrong unit and finding
 * out three months later that their debt is wrong.
 */
function LoanForm({
  account,
  compact = false,
  onSaved,
}: {
  account: Account;
  compact?: boolean;
  onSaved: () => void;
}) {
  const { data: catalog } = useSuspenseQuery(financialCatalogQuery);
  const save = useSetLoanTerms(account.id);
  const [draft, setDraft] = useState<LoanDraft>(() => fromLoan(account));
  // Only after a failed attempt, and then as it is typed: nobody wants to be
  // corrected half way, nor told of something already put right.
  const [checked, setChecked] = useState(false);
  const plain = plainLoan(draft);
  const issues = checked ? validateLoanDraft(plain) : [];
  const wrong = (field: FinancingField) => financingIssue(issues, field);
  const form = useRef<HTMLFormElement>(null);
  const [rebuild, setRebuild] = useState(false);

  function set<K extends keyof LoanDraft>(key: K, value: LoanDraft[K]): void {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    if (validateLoanDraft(plain).length > 0) {
      setChecked(true);
      focusInvalid(form.current);
      return;
    }

    // Awaited rather than given a callback: once there are terms this form may
    // be gone, and a callback goes with it. A refusal is shown below.
    void save
      .mutateAsync(
        loanPayload({ ...plain, accrueFrom: rebuild ? draft.disbursedOn : "" }),
      )
      .then(onSaved, () => undefined);
  }

  return (
    <form ref={form} noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
      {compact ? null : (
        <Card glow="cyan" className="flex flex-col gap-3">
          <p className="font-medium">Falta decirle a Finflow cuánto cuesta</p>
          <p className="text-muted text-sm leading-relaxed">
            Ninguna alerta del banco dice de qué se compone tu cuota: dice que pagaste,
            no cuánto de eso fue interés. Con estos datos Finflow puede cobrar cada mes
            lo que corresponde y decirte cuánto debes de verdad.
          </p>
          <Link to="/guias/prestamos-e-inversiones" className="text-cyan text-sm">
            Qué significa cada campo
          </Link>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Tasa de interés"
          inputMode="decimal"
          placeholder="19.56"
          hint="En porcentaje, tal como aparece en tu contrato."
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
          label="Fecha de desembolso"
          type="date"
          hint="Cuándo te entregaron la plata."
          value={draft.disbursedOn}
          error={wrong("disbursedOn")}
          onChange={(event) => set("disbursedOn", event.target.value)}
        />
        <Field
          label="Plazo en meses"
          inputMode="numeric"
          placeholder="60"
          hint="A cuántos meses lo tomaste."
          value={draft.termMonths}
          error={wrong("termMonths")}
          onChange={(event) => set("termMonths", event.target.value)}
        />
        <Field
          label="Día de corte"
          inputMode="numeric"
          placeholder="15"
          hint="El día del mes en que cierra el extracto y te cobran intereses."
          value={draft.statementDay}
          error={wrong("statementDay")}
          onChange={(event) => set("statementDay", event.target.value)}
        />
        <Field
          label="Día de pago"
          inputMode="numeric"
          placeholder="20"
          hint="Cuándo vence la cuota. Si es el mismo del corte, déjalo vacío."
          value={draft.paymentDay}
          error={wrong("paymentDay")}
          onChange={(event) => set("paymentDay", event.target.value)}
        />
        <AmountField
          label="Monto desembolsado"
          placeholder="60.000.000"
          hint="Opcional. Lo que te prestaron al principio."
          value={draft.principal}
          error={wrong("principal")}
          onChange={(value) => set("principal", value)}
        />
        <AmountField
          label="Cuota mensual"
          placeholder="2.000.000"
          hint="Opcional. Si la dejas vacía, Finflow la calcula."
          value={draft.installment}
          error={wrong("installment")}
          onChange={(value) => set("installment", value)}
        />
        <Select
          label="Forma de pago"
          options={catalog.amortization_styles.map((option) => ({
            value: option.value,
            label: AMORTIZATION_COPY[option.value]?.label ?? option.label,
          }))}
          hint={AMORTIZATION_COPY[draft.style]?.hint}
          value={draft.style}
          onChange={(event) => set("style", event.target.value)}
        />
      </div>

      <Toggle
        checked={draft.installmentCoversCharges}
        onChange={(next) => set("installmentCoversCharges", next)}
        label="La cuota ya incluye los seguros"
        hint="Casi siempre sí: el número del extracto suele traerlos dentro. Si te los cobran aparte, desmárcalo."
      />

      <Charges
        charges={draft.charges}
        issues={issues}
        currency={account.currency}
        onChange={(charges) => set("charges", charges)}
      />

      <Toggle
        checked={rebuild}
        onChange={setRebuild}
        label="Reconstruir desde el desembolso"
        hint="Solo si el saldo que registraste es el monto original. Si escribiste el saldo que te muestra el banco hoy, déjalo apagado: ese número ya trae todos los intereses cobrados hasta ahora."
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

/** The insurances and fees, which is where a credit's real cost hides. */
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
        <p className="font-medium text-sm">Seguros y cobros de cada mes</p>
        <p className="mt-1 max-w-2xl text-muted text-sm leading-relaxed">
          Lo que te cobran además del interés. En una hipoteca casi siempre son dos: el
          seguro de vida deudores, que es un porcentaje del saldo, y el de incendio y
          terremoto, que se calcula sobre el valor asegurado de la vivienda y no baja
          aunque pagues.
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
                placeholder="Seguro de vida deudores"
                hint="Como aparece en tu extracto."
                value={charge.name}
                error={wrong(index, "name")}
                onChange={(event) => update(index, { name: event.target.value })}
              />
              <Select
                label="¿Sobre qué se calcula?"
                options={Object.entries(CHARGE_BASIS_COPY).map(([value, entry]) => ({
                  value,
                  label: entry.label,
                }))}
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
                  label="Porcentaje mensual"
                  inputMode="decimal"
                  placeholder="0.0345"
                  hint="El del mes, no el del año."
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
              {copy?.base ? (
                <AmountField
                  label={`Valor asegurado (${currency})`}
                  placeholder="350.000.000"
                  hint="El avalúo por el que está asegurada la vivienda."
                  value={charge.base}
                  error={wrong(index, "base")}
                  onChange={(base) => update(index, { base })}
                />
              ) : null}
            </div>

            <Toggle
              checked={charge.chargedToBalance}
              onChange={(next) => update(index, { chargedToBalance: next })}
              label="Lo suman a la deuda"
              hint="Apágalo si te lo debitan de otra cuenta: entonces ya llega como su propio movimiento y sumarlo aquí lo cobraría dos veces."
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

function fromLoan(account: Account): LoanDraft {
  const terms = account.loan ?? null;
  if (terms === null) {
    return { ...emptyLoanDraft(), disbursedOn: todayIso(), accrueFrom: "" };
  }

  return {
    ratePercent: toPercent(terms.rate.value),
    rateBasis: terms.rate.basis,
    disbursedOn: terms.disbursed_on,
    termMonths: String(terms.term_months),
    statementDay: String(terms.statement_day),
    paymentDay: String(terms.payment_day),
    style: terms.style,
    principal: shownAmount(terms.principal),
    installment: shownAmount(terms.installment),
    installmentCoversCharges: terms.installment_covers_charges,
    charges: terms.charges.map((charge) => ({
      ...emptyCharge(),
      name: charge.name,
      basis: charge.basis,
      rate: charge.rate === null ? "" : toPercent(charge.rate),
      amount: shownAmount(charge.amount),
      base: shownAmount(charge.base),
      chargedToBalance: charge.charged_to_balance,
    })),
    // Never prefilled from the stored cursor: re-saving the terms must not
    // silently re-anchor the arithmetic somewhere in the past.
    accrueFrom: "",
  };
}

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
      base: shownAmount(charge.base),
      chargedToBalance: charge.charged_to_balance,
    })),
    accrueFrom: "",
  };
}
