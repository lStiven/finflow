/**
 * What is going to be charged, before it is charged.
 *
 * The screen for the spending that has no email behind it: a domiciled gym,
 * the rent, a subscription the bank stopped announcing. Declaring it here is
 * what stops the balance this app shows from drifting away from the real one,
 * month after month, on the most predictable money a person spends.
 *
 * **Declaring a bill is not money.** No balance changes and no movement is
 * recorded: the cards and the figure at the top are a forecast.
 *
 * **Confirming a charge is.** That is the one control on this screen that
 * moves money, and it lives on the timeline rather than on the cards for a
 * reason: what gets paid is one charge of one month, not the bill. A button on
 * the card would have nothing to say about *which* month, and the two the
 * owner is most likely to mean — this one and the one they forgot — are
 * exactly the two a card cannot tell apart.
 *
 * Three pieces, in the order somebody actually reads them: **what is the month
 * going to cost**, then **what do I have declared**, then **when does each one
 * land, and is it paid**. The first is one card with a bar, because "what this
 * month costs" and "what is still to pay" are two numbers that only mean
 * something against each other. The second is a grid of cards, each carrying
 * its own state. The third is a dated rail — the one shape that makes "the
 * 1st, the 4th, the 18th" read as a month passing rather than as three
 * unrelated rows — and now the place where each of those days is answered for.
 */

import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import {
  ArrowRight,
  CalendarClock,
  CalendarOff,
  Check,
  ChevronDown,
  CircleCheck,
  CircleSlash,
  Clock,
  Ellipsis,
  Link2,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  Receipt,
  RotateCcw,
  Snowflake,
  Sparkles,
  Trash2,
  TriangleAlert,
  Wallet,
  X,
  Zap,
  ZapOff,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  accountsQuery,
  type Bill,
  type BillCadence,
  type BillOccurrence,
  type BillsSettlement,
  type BillTotal,
  billsQuery,
  type ChargeProposal,
  categoriesQuery,
  merchantsForFilterQuery,
  type RecurringSeries,
  recurringQuery,
  useAmendBill,
  useDeclareBill,
  useForgetBill,
  useLinkCharge,
  usePauseBill,
  useSetBillAutopay,
  useSettleCharge,
  useSettleDueCharges,
} from "@/api/queries";
import {
  asDeclaration,
  type Certainty,
  certaintyOf,
  evidenceLabel,
  nextChargeLabel,
  suggestions,
} from "@/bills/detected";
import { lookOf } from "@/bills/look";
import {
  billState,
  CADENCES,
  cadenceLabel,
  chargedAmount,
  chargeVerbs,
  doneHow,
  dueLabel,
  formatAmountInput,
  isMatched,
  isSettled,
  MONTH_ORDER,
  type MonthStatus,
  monthReading,
  parseAmount,
  paymentMode,
  pendingHint,
  settledShare,
  splitMonth,
  whenLabel,
} from "@/bills/schedule";
import { AppShell } from "@/components/AppShell";
import { Money } from "@/components/Money";
import { PageHeader, type PageHelp } from "@/components/PageHeader";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { storyOf } from "@/guides/stories";
import { cn } from "@/lib/cn";
import { formatIsoDayMonth, formatMonthKey, todayIso } from "@/lib/dates";
import { differenceOf } from "@/lib/money";
import { categoryLabel, UNCATEGORIZED } from "@/merchants/categories";

/** The select hands back a string; this is where it becomes a cadence. */
function toCadence(value: string): BillCadence {
  return CADENCES.includes(value as BillCadence) ? (value as BillCadence) : "monthly";
}

export const Route = createFileRoute("/facturas")({
  beforeLoad: ({ context }) => {
    if (!context.session) throw redirect({ to: "/login" });
  },
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.query(billsQuery),
      // The picker needs them, and a bill pointing at an account nobody
      // declared is refused by the server — better to offer only what exists.
      context.queryClient.query({ ...accountsQuery("open"), staleTime: "static" }),
      context.queryClient.query({ ...categoriesQuery, staleTime: "static" }),
      // Who charges a bill is one of these; the form offers only them.
      context.queryClient.query(merchantsForFilterQuery),
    ]),
  component: BillsScreen,
});

function BillsScreen() {
  const { data: view } = useSuspenseQuery(billsQuery);
  const [declaring, setDeclaring] = useState(false);
  const today = todayIso();
  const settlement = useSettleDueCharges();
  const asked = useRef(false);

  // Once per visit, as the screen opens. Nothing in this deployment can walk
  // every user on a schedule yet, so the charges that fell due while nobody
  // was looking are settled while somebody *is* — which is also the only
  // moment an undo is worth anything. The ref is what stops React's double
  // mount in development from asking twice.
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    settlement.mutate();
  }, [settlement.mutate]);

  return (
    <AppShell>
      <div className="flex flex-col gap-10">
        <PageHeader
          title="Facturas"
          lead="Lo que se cobra solo y tu banco no avisa por correo."
          help={HELP}
          actions={
            declaring ? null : (
              <Button onClick={() => setDeclaring(true)}>
                <Plus className="size-4" />
                Declarar una factura
              </Button>
            )
          }
        />

        {declaring ? <BillForm onClose={() => setDeclaring(false)} /> : null}

        <Forecast totals={view.totals} />

        {settlement.data ? <Settled view={settlement.data} /> : null}
        {settlement.data ? <Proposals view={settlement.data} /> : null}

        {view.occurrences.length > 0 ? (
          <MonthCharges
            occurrences={view.occurrences}
            bills={view.bills}
            today={today}
          />
        ) : null}

        {view.bills.length === 0 ? (
          <Empty />
        ) : (
          <Section
            title="Declaradas"
            count={view.bills.length}
            lead="Todo lo que declaraste, y cómo va cada una este mes."
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {byMonth(view.bills, view.occurrences).map(({ bill, reading }) => (
                <BillCard
                  key={bill.id}
                  bill={bill}
                  today={today}
                  status={reading.status}
                  statusLabel={reading.label}
                />
              ))}
            </div>
          </Section>
        )}

        <Detected today={today} />
      </div>
    </AppShell>
  );
}

/** What the header paragraph used to say, now a tap away. */
const HELP: PageHelp = {
  id: "facturas",
  story: storyOf("factura"),
  points: [
    {
      icon: Receipt,
      title: "Declarar no mueve plata",
      body: "Una factura avisa lo que viene. Ningún saldo cambia al declararla.",
    },
    {
      icon: Check,
      title: "Pagada es cuando cuenta",
      body: "Al marcar un cobro como pagado se registra el gasto y baja el saldo. Se puede deshacer.",
    },
    {
      icon: Zap,
      title: "Cobrar sola",
      body: "Espera unos días por si tu banco avisa. Si encuentra el movimiento, no agrega nada.",
    },
    {
      icon: Sparkles,
      title: "Propuestas",
      body: "Lo que se repite cada mes aparece abajo para declararlo con un toque. Nada se declara sin ti.",
    },
  ],
};

/** Each card with what its month says, the ones that need somebody first. */
function byMonth(bills: readonly Bill[], occurrences: readonly BillOccurrence[]) {
  return bills
    .map((bill) => ({ bill, reading: monthReading(bill, occurrences) }))
    .sort((a, b) => MONTH_ORDER[a.reading.status] - MONTH_ORDER[b.reading.status]);
}

function SectionTitle({ children, count }: { children: string; count?: number }) {
  return (
    <h2 className="flex items-center gap-2 font-semibold text-base">
      {children}
      {count === undefined ? null : (
        <span className="rounded-full bg-surface-raised px-2 py-0.5 font-normal text-faint text-xs tabular-nums">
          {count}
        </span>
      )}
    </h2>
  );
}

/**
 * One part of the screen: a name, one line saying what it holds, its content.
 *
 * The line is what the old screen was missing. «Declaradas» and «Cobros de
 * noviembre» listed the same bills twice with nothing saying why, and the
 * reader had to work out that one is the bills and the other is this month's
 * charges of them.
 */
function Section({
  title,
  count,
  lead,
  aside,
  children,
}: {
  title: string;
  count?: number;
  lead: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-col gap-1">
          <SectionTitle count={count}>{title}</SectionTitle>
          <p className="text-muted text-sm">{lead}</p>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

/**
 * The one vocabulary for "how is this going", shared by the cards and the
 * rows: the same word, icon and colour mean the same thing everywhere on the
 * screen, which is most of what makes it readable at a glance.
 */
const STATUS: Record<MonthStatus, { icon: typeof Check; tone: string }> = {
  late: { icon: TriangleAlert, tone: "bg-outgoing/12 text-outgoing" },
  pending: { icon: Clock, tone: "bg-warn/10 text-warn" },
  done: { icon: CircleCheck, tone: "bg-incoming/12 text-incoming" },
  skipped: { icon: CircleSlash, tone: "bg-surface-raised text-muted" },
  none: { icon: CalendarOff, tone: "bg-surface-raised text-faint" },
  frozen: { icon: Snowflake, tone: "bg-violet/12 text-violet" },
  paused: { icon: Pause, tone: "bg-surface-raised text-faint" },
};

function StatusChip({ status, label }: { status: MonthStatus; label: string }) {
  const { icon: Icon, tone } = STATUS[status];

  return (
    <span
      className={cn(
        "inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 font-medium text-xs",
        tone,
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {label}
    </span>
  );
}

/**
 * What the month is committed to, as one picture.
 *
 * The bar is the point. Two figures side by side make a reader do the
 * arithmetic — is 310.000 out of 2.008.900 most of it or hardly any? — and the
 * proportion answers that before either number is read.
 *
 * What the filled part *means* changed with this delivery, and for the better:
 * it used to be days gone past, which nobody can act on. Now it is money that
 * has actually left. A month nearly over with an empty bar is somebody who has
 * paid none of their bills, which is exactly the thing worth seeing.
 */
function Forecast({ totals }: { totals: readonly BillTotal[] }) {
  if (totals.length === 0) return null;

  return (
    <Card glow="accent" lift={false} className="flex flex-col gap-5">
      {totals.map((total, index) => (
        <div
          key={total.currency}
          className={cn(
            "flex flex-col gap-3",
            index > 0 && "border-line border-t pt-5",
          )}
        >
          <div className="flex items-baseline justify-between gap-3">
            <figure className="flex min-w-0 flex-col gap-1">
              <figcaption className="text-muted text-sm">
                Lo que cuesta este mes
              </figcaption>
              <Money amount={total.expected} currency={total.currency} size="lg" />
            </figure>
            {totals.length > 1 ? (
              <span className="shrink-0 rounded-full bg-surface-raised px-2.5 py-1 text-faint text-xs">
                {total.currency}
              </span>
            ) : null}
          </div>

          <div
            role="presentation"
            className="h-2.5 w-full overflow-hidden rounded-full bg-surface-raised"
          >
            <div
              className="h-full rounded-full bg-incoming"
              style={{
                width: `${Math.round(
                  settledShare(total.expected, total.outstanding) * 100,
                )}%`,
              }}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <PaidFigure total={total} />
            <figure className="flex flex-col gap-1 sm:items-end sm:text-right">
              <figcaption className="flex items-center gap-1.5 text-muted text-sm">
                <Clock className="size-3.5 text-warn" aria-hidden />
                Falta por pagar
              </figcaption>
              <Money
                amount={total.outstanding}
                currency={total.currency}
                size="md"
                tone={total.outstanding === "0" ? "neutral" : "plain"}
              />
            </figure>
          </div>
        </div>
      ))}

      <p className="text-faint text-xs">
        La barra es lo ya pagado; el resto es previsión hasta que lo marques.
      </p>
    </Card>
  );
}

/**
 * The other half of the bar, said as a figure.
 *
 * The month showed what it costs and what is left, and asked the reader to
 * subtract for the one thing they wanted to know. Exact, through `differenceOf`;
 * not drawn at all if either figure cannot be read, rather than a wrong one.
 */
function PaidFigure({ total }: { total: BillTotal }) {
  const paid = differenceOf(total.expected, total.outstanding);

  if (paid === null) return <span />;

  return (
    <figure className="flex flex-col gap-1">
      <figcaption className="flex items-center gap-1.5 text-muted text-sm">
        <CircleCheck className="size-3.5 text-incoming" aria-hidden />
        Ya pagado
      </figcaption>
      <Money amount={paid} currency={total.currency} size="md" tone="neutral" />
    </figure>
  );
}

function Empty() {
  return (
    <Card lift={false} className="flex flex-col items-center gap-3 py-12 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-surface-raised">
        <Receipt className="size-5 text-faint" />
      </span>
      <p className="max-w-xs text-muted text-sm leading-relaxed">
        Todavía no has declarado ninguna. El gimnasio, el arriendo, el streaming: lo que
        se cobra solo y no llega por correo. Empieza con «Declarar una factura», arriba.
      </p>
    </Card>
  );
}

/**
 * What this visit settled on its own, with the way back.
 *
 * Only ever drawn when something happened, and it says **which** of the two
 * things happened, because they are not the same event and their undos are
 * not the same undo. «Se cobró sola» wrote a movement and moved a balance;
 * «Ya estaba pagada» recognised money that was already there and wrote
 * nothing at all.
 *
 * It is on the screen rather than only in the Telegram alert because the
 * alert can be off, and an automatic charge nobody was told about is exactly
 * the kind of surprise that makes somebody stop trusting a balance.
 */
function Settled({ view }: { view: BillsSettlement }) {
  const settle = useSettleCharge();

  if (view.settled.length === 0) return null;

  return (
    <Card lift={false} className="flex flex-col gap-3">
      <SectionTitle count={view.settled.length}>Se resolvió solo</SectionTitle>
      <ul className="flex flex-col gap-2">
        {view.settled.map((each) => (
          <li
            key={`${each.bill.id}-${each.occurrence.due_on}`}
            className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"
          >
            <span className="flex min-w-0 flex-col">
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="truncate text-sm">{each.bill.name}</span>
                <span className="shrink-0 text-muted text-xs">
                  {formatIsoDayMonth(each.occurrence.due_on)}
                </span>
              </span>
              <span className="text-faint text-xs">
                {each.action === "charged"
                  ? "Se cobró sola: quedó un movimiento nuevo."
                  : "Ya estaba pagada por un movimiento tuyo. No se escribió nada."}
              </span>
            </span>
            <span className="flex items-center gap-2">
              <Money
                amount={chargedAmount(each.occurrence)}
                currency={each.occurrence.currency}
                size="sm"
                tone={each.occurrence.direction === "incoming" ? "positive" : "plain"}
              />
              <ChargeAction
                label={each.action === "charged" ? "Deshacer" : "No es este"}
                on={each.bill.name}
                icon={RotateCcw}
                disabled={settle.isPending}
                onClick={() =>
                  settle.mutate({
                    billId: each.bill.id,
                    period: each.occurrence.due_on,
                    action: each.action === "charged" ? "unpay" : "unlink",
                    currency: each.occurrence.currency,
                  })
                }
              />
            </span>
          </li>
        ))}
      </ul>
      {settle.isError ? <Failure error={settle.error} /> : null}
    </Card>
  );
}

/**
 * The charges the app refused to decide on its own.
 *
 * Two movements that could both be the gym, or one whose figure is nowhere
 * near what the bill says. Linking one **writes nothing**: it says that the
 * money already recorded is what this charge cost, which is the whole point —
 * confirming instead would record the same money twice.
 */
function Proposals({ view }: { view: BillsSettlement }) {
  if (view.proposals.length === 0) return null;

  return (
    <Section
      title="¿Es este el cobro?"
      count={view.proposals.length}
      lead={
        <>
          Ya están en tu historial. Enlazar uno{" "}
          <strong className="text-text">no escribe nada</strong>: dice que ese dinero es
          el de la factura.
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {view.proposals.map((proposal) => (
          <Proposal
            key={`${proposal.bill_id}-${proposal.occurrence.due_on}`}
            proposal={proposal}
          />
        ))}
      </div>
    </Section>
  );
}

function Proposal({ proposal }: { proposal: ChargeProposal }) {
  const today = todayIso();
  const link = useLinkCharge();
  const [linked, setLinked] = useState<string | null>(null);

  // The question is answered, and the card has to stop asking it. The list it
  // was drawn from is the one-shot answer of the sweep, which nothing
  // invalidates — so without this the buttons stay live and a second tap
  // quietly re-points the charge at a different movement.
  if (linked !== null) {
    const chosen = proposal.candidates.find((each) => each.movement_id === linked);

    return (
      <Card lift={false} className="flex flex-col gap-1">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-sm">{proposal.bill_name}</span>
          <span className="text-muted text-xs">
            {formatIsoDayMonth(proposal.occurrence.due_on)}
          </span>
        </span>
        <span className="text-accent text-xs">
          Enlazado con {chosen?.counterparty ?? "ese movimiento"}. No se escribió nada.
        </span>
      </Card>
    );
  }

  return (
    <Card lift={false} className="flex flex-col gap-2">
      <span className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-sm">{proposal.bill_name}</span>
        <span className="text-muted text-xs">
          {formatIsoDayMonth(proposal.occurrence.due_on)},{" "}
          {dueLabel(proposal.occurrence, today)}
        </span>
      </span>

      <ul className="flex flex-col gap-1.5">
        {proposal.candidates.map((candidate) => (
          <li
            key={candidate.movement_id}
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1"
          >
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm" title={candidate.counterparty}>
                {candidate.counterparty}
              </span>
              <span className="text-faint text-xs">
                {formatIsoDayMonth(candidate.occurred_on)},{" "}
                {candidate.quality === "certain" ? "cuadra" : "se parece"}
              </span>
            </span>
            <span className="flex items-center gap-2">
              <Money
                amount={candidate.amount}
                currency={candidate.currency}
                size="sm"
                tone="neutral"
              />
              <ChargeAction
                label="Es este"
                on={proposal.bill_name}
                icon={Link2}
                tone="accent"
                disabled={link.isPending}
                onClick={() =>
                  link.mutate(
                    {
                      billId: proposal.bill_id,
                      period: proposal.occurrence.due_on,
                      movementId: candidate.movement_id,
                    },
                    { onSuccess: () => setLinked(candidate.movement_id) },
                  )
                }
              />
            </span>
          </li>
        ))}
      </ul>

      {link.isError ? <Failure error={link.error} /> : null}
    </Card>
  );
}

/**
 * One bill, as a tile.
 *
 * Square-ish and in a mosaic rather than a stack of rows, because the question
 * this screen answers — "what is coming, and how much of it" — is a shape
 * question before it is a reading question. A column of identical rows has to
 * be read line by line; a grid is scanned.
 *
 * The icon and the hue come from the category (`lookOf`), so the same bill
 * looks the same every time and the eye has something to aim at. The lift and
 * the glow on hover are the app's own `.surface` behaviour, which every other
 * clickable card here already has — this one had it switched off, which is
 * what made the first version feel dead.
 *
 * Its four actions live behind one labelled «Opciones», and open as words in
 * the tile itself. They used to be four bare icons at 32 px whose meaning was
 * a `title` — which a phone never shows — so a lightning bolt that arms an
 * automatic charge sat one slip away from a bin. Every action and every
 * failure is said in the tile it happened in.
 */
function BillCard({
  bill,
  today,
  status,
  statusLabel,
}: {
  bill: Bill;
  today: string;
  /** How this month stands for it (`monthReading`), said before anything else. */
  status: MonthStatus;
  statusLabel: string;
}) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [arming, setArming] = useState(false);
  const [menu, setMenu] = useState(false);
  const pause = usePauseBill();
  const forget = useForgetBill();
  const autopay = useSetBillAutopay();
  const state = billState(bill);
  const paused = bill.status === "paused";
  const look = lookOf({ category: bill.category, direction: bill.direction });
  const Icon = state === "frozen" ? Snowflake : look.icon;
  // Whichever of the three failed last; each is reset when it is tried again.
  const failure = pause.error ?? forget.error ?? autopay.error;

  if (editing) {
    return (
      <div className="col-span-full">
        <BillForm bill={bill} onClose={() => setEditing(false)} />
      </div>
    );
  }

  return (
    <Card
      glow={paused ? "none" : look.glow}
      className={cn(
        "group flex min-h-52 flex-col gap-3 p-4",
        paused && "opacity-70",
        status === "late" && "border-outgoing/40",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span
          aria-hidden
          className={cn(
            "grid size-10 shrink-0 place-items-center rounded-xl",
            "transition-transform duration-200 motion-safe:group-hover:scale-110",
            paused ? "bg-surface-raised text-faint" : look.badge,
          )}
        >
          <Icon className="size-[1.125rem]" />
        </span>

        {bill.autopay ? (
          <span
            className="flex shrink-0 items-center gap-1 rounded-full bg-surface-raised px-2 py-0.5 text-accent text-xs"
            title="Se cobra sola unos días después de cada fecha, si ningún movimiento tuyo cuadra con el cobro."
          >
            <Zap className="size-3" aria-hidden />
            Se cobra sola
          </span>
        ) : null}
      </div>

      {menu ? (
        <div className="rise flex flex-1 flex-col justify-end gap-1">
          {/* The tile's own content gives way to the menu, so the name stays:
              which bill is about to change is the one thing to keep in view. */}
          <span className="mb-1 truncate font-medium text-sm" title={bill.name}>
            {bill.name}
          </span>
          <MenuAction
            label="Editar"
            on={bill.name}
            icon={Pencil}
            onClick={() => {
              setMenu(false);
              setEditing(true);
            }}
          />
          <MenuAction
            label={bill.autopay ? "No cobrar sola" : "Cobrar sola"}
            on={bill.name}
            icon={bill.autopay ? ZapOff : Zap}
            disabled={autopay.isPending || paused}
            hint={paused && !bill.autopay ? "Reanúdala primero" : undefined}
            onClick={() => {
              setMenu(false);
              if (bill.autopay) {
                autopay.mutate({ billId: bill.id, enabled: false });
              } else {
                autopay.reset();
                setArming(true);
              }
            }}
          />
          <MenuAction
            label={paused ? "Reanudar" : "Pausar"}
            on={bill.name}
            icon={paused ? Play : Pause}
            disabled={pause.isPending}
            onClick={() =>
              pause.mutate(
                { billId: bill.id, paused: !paused },
                { onSuccess: () => setMenu(false) },
              )
            }
          />
          <MenuAction
            label="Borrar"
            on={bill.name}
            icon={Trash2}
            tone="danger"
            onClick={() => {
              setMenu(false);
              forget.reset();
              setConfirming(true);
            }}
          />
          {failure ? <Failure error={failure} /> : null}
          <button
            type="button"
            onClick={() => setMenu(false)}
            className="mt-1 min-h-11 rounded-lg text-faint text-xs hover:text-text"
          >
            Cerrar
          </button>
        </div>
      ) : arming ? (
        <div className="flex flex-1 flex-col justify-end gap-2">
          {/* The warning is the point of the step. Arming is the only switch
              on this screen that ends in money moving without anybody
              pressing anything, so it says what it will do before it does
              it. */}
          <span className="text-muted text-xs leading-relaxed">
            Cada cobro <strong className="text-text">escribirá un movimiento</strong>:
            mueve el saldo y cuenta como gasto del mes. Espera unos días por si el banco
            te avisa, y empieza desde el próximo cobro.
          </span>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              className="px-3 py-1.5 text-accent text-xs"
              disabled={autopay.isPending}
              aria-label={`Sí, cobrar sola ${bill.name}`}
              onClick={() =>
                autopay.mutate(
                  { billId: bill.id, enabled: true },
                  { onSuccess: () => setArming(false) },
                )
              }
            >
              Sí, que se cobre sola
            </Button>
            <Button
              variant="ghost"
              className="px-3 py-1.5 text-xs"
              onClick={() => setArming(false)}
            >
              Cancelar
            </Button>
          </div>
          {autopay.error ? <Failure error={autopay.error} /> : null}
        </div>
      ) : confirming ? (
        <div className="flex flex-1 flex-col justify-end gap-2">
          <span className="text-muted text-xs leading-relaxed">
            ¿Borrar «{bill.name}»? No borra ningún movimiento.
          </span>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              className="px-3 py-1.5 text-outgoing text-xs"
              disabled={forget.isPending}
              aria-label={`Sí, borrar ${bill.name}`}
              onClick={() => forget.mutate(bill.id)}
            >
              Sí, borrar
            </Button>
            <Button
              variant="ghost"
              className="px-3 py-1.5 text-xs"
              onClick={() => setConfirming(false)}
            >
              Cancelar
            </Button>
          </div>
          {forget.error ? <Failure error={forget.error} /> : null}
        </div>
      ) : (
        <>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="truncate font-medium text-base" title={bill.name}>
              {bill.name}
            </span>
            <Money
              amount={bill.amount}
              currency={bill.currency}
              size="sm"
              tone={bill.direction === "incoming" ? "positive" : "plain"}
            />
            <span className="truncate text-faint text-xs">
              {cadenceLabel(bill.cadence)}
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <StatusChip status={status} label={statusLabel} />
            {bill.next_occurrence ? (
              <span
                className={cn(
                  "text-xs",
                  state === "overdue" ? "text-outgoing" : "text-muted",
                )}
              >
                Próximo: {formatIsoDayMonth(bill.next_occurrence.due_on)},{" "}
                {whenLabel(bill.next_occurrence.due_on, today)}
              </span>
            ) : (
              <span className="truncate text-faint text-xs">Sin próximo cobro</span>
            )}
          </div>

          {failure ? <Failure error={failure} /> : null}

          <button
            type="button"
            onClick={() => setMenu(true)}
            aria-label={`Opciones de ${bill.name}`}
            className="-mb-1 inline-flex min-h-11 items-center gap-1.5 self-end rounded-lg px-2 text-muted text-xs transition-colors hover:bg-surface-raised hover:text-text"
          >
            <Ellipsis className="size-4" aria-hidden />
            Opciones
          </button>
        </>
      )}
    </Card>
  );
}

/**
 * One of a bill's actions, as a word and not a glyph.
 *
 * The accessible name still carries the bill — «Pausar Gimnasio» — so a
 * screen reader in a grid of tiles knows which one it is about to change.
 */
function MenuAction({
  label,
  on,
  icon: Icon,
  onClick,
  disabled = false,
  hint,
  tone = "plain",
}: {
  label: string;
  on: string;
  icon: typeof Pencil;
  onClick: () => void;
  disabled?: boolean;
  /** Why it is off, when it is: a greyed button with no reason is a riddle. */
  hint?: string;
  tone?: "plain" | "danger";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={`${label} ${on}`}
      className={cn(
        "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm transition-colors",
        "hover:bg-surface-raised disabled:cursor-not-allowed disabled:opacity-45",
        tone === "danger" ? "text-outgoing" : "text-text",
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0">
        <span className="block">{label}</span>
        {hint ? <span className="block text-faint text-xs">{hint}</span> : null}
      </span>
    </button>
  );
}

/** A failed action, said where it was tried and announced as it happens. */
function Failure({ error }: { error: Error }) {
  return (
    <span role="alert" className="text-outgoing text-xs">
      {error.message}
    </span>
  );
}

/**
 * Declaring and correcting, in one form.
 *
 * Two forms would be two places for the same fields to disagree; what changes
 * between them is only which mutation runs and what the fields start as.
 */
function BillForm({ bill, onClose }: { bill?: Bill; onClose: () => void }) {
  const { data: accounts } = useSuspenseQuery(accountsQuery("open"));
  const { data: categories } = useSuspenseQuery(categoriesQuery);
  const { data: merchants } = useSuspenseQuery(merchantsForFilterQuery);
  const declare = useDeclareBill();
  const amend = useAmendBill(bill?.id ?? "");
  const saving = bill ? amend : declare;

  const [name, setName] = useState(bill?.name ?? "");
  const [amount, setAmount] = useState(bill ? formatAmountInput(bill.amount) : "");
  const [cadence, setCadence] = useState<BillCadence>(bill?.cadence ?? "monthly");
  const [startsOn, setStartsOn] = useState(bill?.starts_on ?? todayIso());
  const [accountId, setAccountId] = useState(bill?.account_id ?? "");
  // The category is what the tile draws its icon and its hue from, and what a
  // confirmed charge will carry into the reports. Empty is a real answer.
  const [category, setCategory] = useState(bill?.category ?? "");
  // Electricity, water: the amount above is an average, and a payment from
  // the same merchant within half of it pays the bill without asking.
  const [variable, setVariable] = useState(bill?.variable_amount ?? false);
  // The name is the owner's words; this is who the bank will say charged it.
  const [merchantId, setMerchantId] = useState(bill?.merchant_id ?? "");
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const parsed = parseAmount(amount);

    if (name.trim() === "") return setError("Ponle un nombre.");
    if (parsed === null) {
      return setError("El monto tiene que ser un número mayor que cero.");
    }

    setError(null);
    const onSuccess = () => onClose();
    const shared = {
      name: name.trim(),
      amount: parsed,
      currency: "COP" as const,
      cadence,
      starts_on: startsOn,
      variable_amount: variable,
    };

    if (bill) {
      amend.mutate(
        {
          ...shared,
          direction: bill.direction,
          category: category === "" ? null : category,
          // Absence means "leave it alone" on a correction, so taking the
          // account off has to say so out loud.
          account_id: accountId === "" ? null : accountId,
          merchant_id: merchantId === "" ? null : merchantId,
          clear_account: accountId === "" && bill.account_id !== null,
          clear_category: category === "" && bill.category !== null,
          clear_merchant: merchantId === "" && bill.merchant_id !== null,
        },
        { onSuccess },
      );

      return;
    }

    declare.mutate(
      {
        ...shared,
        direction: "outgoing",
        category: category === "" ? null : category,
        account_id: accountId === "" ? null : accountId,
        merchant_id: merchantId === "" ? null : merchantId,
      },
      { onSuccess },
    );
  };

  return (
    <Card glow="cyan" lift={false} className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-medium">{bill ? "Editar factura" : "Nueva factura"}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar"
          className="grid size-8 place-items-center rounded-lg text-faint hover:bg-surface-raised hover:text-text"
        >
          <X className="size-4" />
        </button>
      </div>

      <Field
        label="Nombre"
        icon={Receipt}
        value={name}
        maxLength={120}
        placeholder="Gimnasio"
        onChange={(event) => setName(event.target.value)}
      />

      <Select
        label="¿Quién te cobra?"
        value={merchantId}
        onChange={(event) => setMerchantId(event.target.value)}
        placeholder="Elige el comercio"
        hint="El nombre de arriba es como tú la llamas. Con el comercio, Finflow reconoce el pago aunque el banco lo escriba distinto."
        options={[
          ...merchants.merchants.map((merchant) => ({
            value: merchant.id,
            label: merchant.display_name,
          })),
          // Kept visible when the list does not reach it — past the first
          // hundred, or merged away since — rather than reading as "none".
          ...(bill?.merchant_id &&
          !merchants.merchants.some((merchant) => merchant.id === bill.merchant_id)
            ? [{ value: bill.merchant_id, label: "El comercio que ya tenía" }]
            : []),
        ]}
      />

      <Field
        label="Monto"
        icon={Wallet}
        inputMode="decimal"
        value={amount}
        placeholder="120.000"
        onChange={(event) => setAmount(event.target.value)}
      />

      <label className="flex items-center justify-between gap-3 rounded-xl border border-line bg-ink p-3.5">
        <span className="min-w-0">
          <span className="block font-medium text-sm">El monto cambia cada mes</span>
          <span className="block text-faint text-xs">
            Como la luz o el agua: pon un promedio, y el pago de ese comercio se marca
            solo aunque llegue distinto.
          </span>
        </span>
        <input
          type="checkbox"
          className="size-5 shrink-0 accent-violet"
          checked={variable}
          onChange={(event) => setVariable(event.target.checked)}
        />
      </label>

      <Select
        label="Cada cuánto"
        value={cadence}
        onChange={(event) => setCadence(toCadence(event.target.value))}
        options={CADENCES.map((value) => ({ value, label: cadenceLabel(value) }))}
      />

      <Field
        label="Primer cobro"
        icon={CalendarClock}
        type="date"
        value={startsOn}
        hint="De aquí sale el día de todos los siguientes."
        onChange={(event) => setStartsOn(event.target.value)}
      />

      <Select
        label="Categoría"
        value={category}
        onChange={(event) => setCategory(event.target.value)}
        placeholder="Sin categoría"
        hint="Decide el icono de la ficha, y la categoría del gasto cuando se confirme."
        options={categories.categories
          .filter((option) => option.value !== UNCATEGORIZED)
          .map((option) => ({
            value: option.value,
            label: categoryLabel(option.value, option.label),
          }))}
      />

      <Select
        label="Sale de"
        value={accountId}
        onChange={(event) => setAccountId(event.target.value)}
        placeholder="Ninguna cuenta"
        hint="Opcional: si se paga en efectivo o no quieres atarla, déjala sin cuenta."
        options={accounts.accounts.map((account) => ({
          value: account.id,
          label: account.name,
        }))}
      />

      {error ? <p className="text-outgoing text-sm">{error}</p> : null}
      {saving.isError ? (
        <p role="alert" className="text-outgoing text-sm">
          {saving.error.message}
        </p>
      ) : null}

      <Button onClick={submit} disabled={saving.isPending} full>
        {saving.isPending ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <Check className="size-4" />
        )}
        {bill ? "Guardar" : "Declarar"}
      </Button>
    </Card>
  );
}

/**
 * The month's charges, by what is left to do.
 *
 * It used to be a rail of days, and it asked the reader to work out the one
 * thing they opened it for — what do I still owe? — from a calendar where
 * paid and unpaid sat side by side with equal weight. So: what is pending
 * first, each saying when it falls and what will happen to it; what is done
 * folded underneath, each saying how it got done.
 *
 * The buttons live here rather than on the cards because **what gets paid is
 * one charge of one month, not the bill**. A card knows nothing about which
 * month somebody means.
 */
function MonthCharges({
  occurrences,
  bills,
  today,
}: {
  occurrences: readonly BillOccurrence[];
  bills: readonly Bill[];
  today: string;
}) {
  const byId = new Map(bills.map((bill) => [bill.id, bill]));
  const { pending, done } = splitMonth(occurrences);
  // Folded while something is still pending — the done ones are the answer
  // to a question nobody is asking yet. Opened by anything settled here, so
  // the charge just marked is visible where it went.
  const [showDone, setShowDone] = useState(false);
  const onlyOutgoing = occurrences.every((each) => each.direction === "outgoing");
  // «octubre», from «octubre de 2026»: the year is never in doubt here.
  const month = formatMonthKey(today.slice(0, 7)).split(" ")[0] ?? "este mes";

  return (
    <Section
      title={onlyOutgoing ? `Por pagar en ${month}` : `Pendientes de ${month}`}
      count={pending.length}
      lead="Los cobros de este mes que nadie ha marcado todavía, por fecha."
      aside={
        <span className="flex items-center gap-1.5 text-muted text-sm">
          <CircleCheck className="size-3.5 text-incoming" aria-hidden />
          {done.length} {onlyOutgoing ? "pagados" : "listos"}
        </span>
      }
    >
      {pending.length > 0 ? (
        <Card lift={false} className="flex flex-col gap-0 p-0">
          {pending.map((occurrence, index) => (
            <Charge
              key={`${occurrence.bill_id}-${occurrence.due_on}`}
              occurrence={occurrence}
              bill={byId.get(occurrence.bill_id)}
              today={today}
              divided={index > 0}
              onSettled={() => setShowDone(true)}
            />
          ))}
        </Card>
      ) : (
        <Card lift={false} className="flex items-center gap-3">
          <CircleCheck className="size-5 shrink-0 text-incoming" aria-hidden />
          <p className="text-muted text-sm">No queda nada por pagar este mes.</p>
        </Card>
      )}

      {done.length > 0 ? (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setShowDone((open) => !open)}
            aria-expanded={showDone || pending.length === 0}
            className="-my-2 inline-flex min-h-11 items-center gap-1.5 self-start text-muted text-xs transition-colors hover:text-text"
          >
            <ChevronDown
              aria-hidden
              className={cn(
                "size-3.5 transition-transform duration-200",
                (showDone || pending.length === 0) && "rotate-180",
              )}
            />
            {showDone || pending.length === 0
              ? `Ocultar ${onlyOutgoing ? "los pagados" : "los listos"}`
              : `Ver ${onlyOutgoing ? "los pagados" : "los listos"} (${done.length})`}
          </button>

          {showDone || pending.length === 0 ? (
            <Card lift={false} className="rise flex flex-col gap-0 p-0">
              {done.map((occurrence, index) => (
                <Charge
                  key={`${occurrence.bill_id}-${occurrence.due_on}`}
                  occurrence={occurrence}
                  bill={byId.get(occurrence.bill_id)}
                  today={today}
                  divided={index > 0}
                  onSettled={() => setShowDone(true)}
                />
              ))}
            </Card>
          ) : null}
        </div>
      ) : null}
    </Section>
  );
}

/** One charge in the same words as the cards: the screen has one vocabulary. */
function chargeReading(occurrence: BillOccurrence): {
  status: MonthStatus;
  label: string;
} {
  const incoming = occurrence.direction === "incoming";

  switch (occurrence.state) {
    case "paid":
      return { status: "done", label: incoming ? "Recibida" : "Pagada" };
    case "skipped":
      return { status: "skipped", label: "Este mes no" };
    case "overdue":
      return { status: "late", label: incoming ? "Sin llegar" : "Atrasada" };
    default:
      return { status: "pending", label: incoming ? "Por llegar" : "Por pagar" };
  }
}

/**
 * One charge: what it is, what it costs, when it falls, and what will happen
 * to it — or how it got done.
 *
 * Pending, it says how it gets answered (`paymentMode`): the bank's email, the
 * automatic charge, or its owner. That decides the buttons too. A bill the
 * bank reports keeps «Ya lo pagué» second and warns before it writes:
 * marking it first and then receiving the email counts the same money twice.
 *
 * The figure shown once it is paid is what actually moved, not what the bill
 * projects — the two differ whenever a price went up.
 */
function Charge({
  occurrence,
  bill,
  today,
  divided,
  onSettled,
}: {
  occurrence: BillOccurrence;
  bill: Bill | undefined;
  today: string;
  divided: boolean;
  onSettled: () => void;
}) {
  const [paying, setPaying] = useState(false);
  const settle = useSettleCharge();
  const settled = isSettled(occurrence);
  const paid = occurrence.state === "paid";
  const verbs = chargeVerbs(occurrence);
  const matched = isMatched(occurrence);
  const name = bill?.name ?? "Factura";
  const mode = bill ? paymentMode(bill, occurrence.due_on) : "manual";
  const late = occurrence.state === "overdue";
  const reading = chargeReading(occurrence);

  // Paying brings the new state in from below; undoing it brings it back from
  // above, so the direction itself says which way the money went.
  const wasSettled = useRef(settled);
  const swap = settled === wasSettled.current ? "" : settled ? "swap-in" : "swap-back";
  useEffect(() => {
    wasSettled.current = settled;
  }, [settled]);

  const run = (
    action: "pay" | "unpay" | "skip" | "unskip" | "unlink",
    amount?: string,
  ) =>
    settle.mutate(
      {
        billId: occurrence.bill_id,
        period: occurrence.due_on,
        action,
        amount,
        // The charge's own currency, never a constant: the server refuses an
        // amount in a currency the bill is not in rather than converting it.
        currency: occurrence.currency,
      },
      {
        onSuccess: () => {
          setPaying(false);
          onSettled();
        },
      },
    );

  return (
    <div
      className={cn(
        "flex flex-col gap-2 px-4 py-4 sm:px-5",
        divided && "border-line/60 border-t",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col gap-1.5">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <span
              className={cn(
                "min-w-0 truncate font-medium text-base",
                settled ? "text-muted" : "text-text",
                occurrence.state === "skipped" && "line-through",
              )}
            >
              {name}
            </span>
            <span key={reading.status} className={swap}>
              <StatusChip status={reading.status} label={reading.label} />
            </span>
          </span>
          <span
            key={`${settled}`}
            className={cn(
              "text-sm",
              swap,
              settled ? "text-faint" : late ? "text-outgoing" : "text-muted",
            )}
          >
            {settled
              ? `${formatIsoDayMonth(occurrence.due_on)}, ${doneHow(occurrence, bill)}`
              : `${formatIsoDayMonth(occurrence.due_on)}, ${dueLabel(occurrence, today)}`}
          </span>
        </span>
        <Money
          amount={chargedAmount(occurrence)}
          currency={occurrence.currency}
          size="sm"
          tone={
            occurrence.direction === "incoming"
              ? "positive"
              : settled
                ? "neutral"
                : "plain"
          }
        />
      </div>

      {settled ? null : (
        <span className="text-faint text-xs">
          {pendingHint(mode, occurrence, formatIsoDayMonth)}
        </span>
      )}

      {settle.isError ? <Failure error={settle.error} /> : null}

      {paying ? (
        <PayForm
          occurrence={occurrence}
          bankReports={mode === "bank"}
          pending={settle.isPending}
          onCancel={() => setPaying(false)}
          onConfirm={(amount) => run("pay", amount)}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-1">
          {paid && occurrence.movement_id ? (
            <Link
              to="/transacciones/$transactionId"
              params={{ transactionId: occurrence.movement_id }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-cyan text-xs transition-colors hover:bg-surface-raised hover:text-text"
            >
              Ver el movimiento
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          ) : null}

          {settled ? (
            <ChargeAction
              label={paid ? verbs.undo : "Sí va este mes"}
              on={name}
              icon={RotateCcw}
              disabled={settle.isPending}
              onClick={() => run(paid ? (matched ? "unlink" : "unpay") : "unskip")}
            />
          ) : (
            <>
              <ChargeAction
                label={
                  mode === "bank" && occurrence.direction === "outgoing"
                    ? `${verbs.settle} por otro lado`
                    : verbs.settle
                }
                on={name}
                icon={Check}
                // The one to press, unless the bank is going to answer it.
                tone={mode === "bank" ? "plain" : "accent"}
                disabled={settle.isPending}
                onClick={() => setPaying(true)}
              />
              <ChargeAction
                label="Este mes no"
                on={name}
                icon={CircleSlash}
                disabled={settle.isPending}
                onClick={() => run("skip")}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Confirming, with the chance to correct the figure.
 *
 * Prefilled with what the bill says, because that is right most months. The
 * field exists for the month it is not — and it is the *amount* and not the
 * date, because the date is the charge's identity and correcting that would
 * be a different charge. When the money moved is recorded as the charge's own
 * day; somebody who needs to move it edits the movement, where every other
 * correction in this app is made.
 */
function PayForm({
  occurrence,
  bankReports = false,
  pending,
  onCancel,
  onConfirm,
}: {
  occurrence: BillOccurrence;
  /** The bank reports this bill: marking it first and then receiving the
   * email would count the same money twice. */
  bankReports?: boolean;
  pending: boolean;
  onCancel: () => void;
  onConfirm: (amount: string | undefined) => void;
}) {
  const [amount, setAmount] = useState(formatAmountInput(occurrence.amount));
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const parsed = parseAmount(amount);

    if (parsed === null) {
      setError("El monto tiene que ser un número mayor que cero.");

      return;
    }

    setError(null);
    onConfirm(parsed === occurrence.amount ? undefined : parsed);
  };

  const incoming = occurrence.direction === "incoming";

  return (
    <div className="flex flex-col gap-2 rounded-lg bg-surface-raised/60 p-3">
      {bankReports ? (
        <p className="flex items-start gap-2 text-warn text-xs leading-relaxed">
          <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          Tu banco avisa este cobro. Márcalo solo si lo pagaste por otro lado: si luego
          llega el correo, se contaría dos veces.
        </p>
      ) : null}
      {/* Said here rather than once at the top of the screen, because this is
          the moment it matters: the difference between «anoté cuánto me va a
          costar» and «se movió mi plata» is exactly what somebody gets wrong
          the first time they press this. And if planning is what they were
          after, the screen that does it has a name. */}
      <p className="text-faint text-xs leading-relaxed">
        <strong className="text-text">Escribe un movimiento nuevo</strong> y{" "}
        {incoming ? "cuenta como ingreso" : "cuenta como gasto"} del mes.{" "}
        {incoming ? null : (
          <>
            ¿Solo querías apartar la plata?{" "}
            <Link to="/presupuestos" className="text-accent hover:underline">
              Eso es un presupuesto
            </Link>
            .
          </>
        )}
      </p>

      <label className="flex items-center gap-2 text-faint text-xs">
        <span className="shrink-0">{chargeVerbs(occurrence).amount}</span>
        <input
          inputMode="decimal"
          value={amount}
          aria-label={`Monto cobrado el ${occurrence.due_on}`}
          onChange={(event) => setAmount(event.target.value)}
          className="w-full min-w-0 rounded-md border border-line bg-surface px-2 py-1 text-sm text-text tabular-nums"
        />
      </label>

      {error ? (
        <span role="alert" className="text-outgoing text-xs">
          {error}
        </span>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button onClick={submit} disabled={pending} className="px-3 py-1.5 text-xs">
          {pending ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Check className="size-3.5" />
          )}
          Confirmar
        </Button>
        <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

/**
 * One action on one charge.
 *
 * The accessible name carries the bill, like the card's own buttons: a month
 * of charges is a dozen buttons called "Pagar" to anybody reading with a
 * screen reader, and that is exactly how the wrong one gets pressed.
 */
function ChargeAction({
  label,
  on,
  icon: Icon,
  onClick,
  disabled = false,
  tone = "plain",
}: {
  label: string;
  on: string;
  icon: typeof Check;
  onClick: () => void;
  disabled?: boolean;
  tone?: "plain" | "accent";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={`${label} ${on}`}
      className={cn(
        "group/undo flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs transition-colors",
        "hover:bg-surface-raised disabled:cursor-not-allowed disabled:opacity-45",
        tone === "accent" ? "text-accent" : "text-muted hover:text-text",
      )}
    >
      <Icon
        className={cn(
          "size-3.5",
          // The way back, felt: the arrow winds back as it is pressed.
          Icon === RotateCcw &&
            "motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-active/undo:-rotate-180",
        )}
      />
      {label}
    </button>
  );
}

/**
 * What looks like it repeats, and is not declared yet.
 *
 * The other half of this feature, and the weaker one by design: everything
 * above is somebody's own statement about their money, and this is the app
 * guessing from what the ledger already holds. So it sits at the bottom, it
 * proposes rather than does, and **accepting one is declaring a bill** —
 * literally the same call the form above makes, with the figures filled in.
 *
 * It is an enrichment and it behaves like one. While it is loading there is
 * nothing here, and if it fails there is nothing here either: a screen whose
 * point is the month must not show an error about a suggestion.
 *
 * Empty means "not enough history yet" far more often than "you have no
 * subscriptions" — three charges at one merchant is what it takes — so
 * nothing is rendered rather than a line claiming there is nothing to find.
 */
function Detected({ today }: { today: string }) {
  const { data } = useQuery(recurringQuery);
  const found = suggestions(data?.series ?? []);

  if (found.length === 0) return null;

  return (
    <Section
      title="Parece que se repiten"
      count={found.filter((each) => each.bill_id === null).length}
      lead={
        <>
          Vuelven cada cierto tiempo en tu historial.{" "}
          <strong className="text-text">Nada se declara sin ti</strong>.
        </>
      }
    >
      <Card lift={false} className="flex flex-col gap-0 p-0">
        {found.map((series, index) => (
          <Suggestion
            key={series.key}
            series={series}
            today={today}
            first={index === 0}
          />
        ))}
      </Card>
    </Section>
  );
}

/** How sure the detector is, in the one word a reader acts on. */
const CERTAINTY: Record<Certainty, { label: string; tone: string }> = {
  high: { label: "Muy probable", tone: "text-accent" },
  medium: { label: "Probable", tone: "text-muted" },
  low: { label: "Puede ser", tone: "text-faint" },
};

/**
 * One suggestion: what it looks like, what it costs, and the evidence.
 *
 * The evidence line is the part that earns the trust. "4 cobros, ninguno
 * faltó" is something somebody can check against their own bank in ten
 * seconds; a percentage is a number they have to take on faith, which on a
 * money screen is the same as ignoring it.
 *
 * A variable charge says so out loud — «≈ $88.900» — because "about ninety
 * thousand" and "ninety thousand" are different promises, and declaring the
 * second when the app meant the first puts a wrong figure into the month's
 * forecast every month.
 */
function Suggestion({
  series,
  today,
  first,
}: {
  series: RecurringSeries;
  today: string;
  first: boolean;
}) {
  const declare = useDeclareBill();
  const look = lookOf({ category: series.category, direction: series.direction });
  const Icon = look.icon;
  const certainty = CERTAINTY[certaintyOf(series)];
  const declared = series.bill_id !== null;

  return (
    <div
      className={cn(
        "flex flex-col gap-3 p-4 sm:flex-row sm:items-center",
        !first && "border-line/60 border-t",
        declared && "opacity-60",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-xl",
          declared ? "bg-surface-raised text-faint" : look.badge,
        )}
      >
        <Icon className="size-[1.125rem]" />
      </span>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="min-w-0 truncate font-medium text-sm" title={series.name}>
            {series.name}
          </span>
          <span className={cn("shrink-0 text-[0.6875rem]", certainty.tone)}>
            {certainty.label}
          </span>
        </span>
        <span className="flex flex-wrap gap-x-3 text-faint text-xs leading-relaxed">
          <span>{cadenceLabel(series.cadence)}</span>
          <span>
            {nextChargeLabel(series, formatIsoDayMonth(series.next_due_on), today)}
          </span>
          <span>{evidenceLabel(series)}</span>
        </span>
      </div>

      <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
        <span className="flex items-baseline gap-1">
          {series.variable ? (
            <span className="text-muted text-sm" title="El monto cambia cada vez">
              ≈
            </span>
          ) : null}
          <Money amount={series.amount} currency={series.currency} size="sm" />
        </span>

        {declared ? (
          <span className="shrink-0 rounded-full bg-surface-raised px-2 py-0.5 text-faint text-[0.6875rem]">
            Ya declarada
          </span>
        ) : (
          <Button
            variant="ghost"
            className="shrink-0 px-3 py-1.5 text-xs"
            aria-label={`Declarar ${series.name} como factura`}
            disabled={declare.isPending}
            onClick={() => declare.mutate(asDeclaration(series))}
          >
            {declare.isPending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Sparkles className="size-3.5" />
            )}
            Declarar
          </Button>
        )}
      </div>

      {declare.isError ? <Failure error={declare.error} /> : null}
    </div>
  );
}
