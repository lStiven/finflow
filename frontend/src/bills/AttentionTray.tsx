import { Link2, Snowflake, Sparkles, TriangleAlert } from "lucide-react";
import {
  type ComponentType,
  type ReactNode,
  type Ref,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  type Bill,
  type BillOccurrence,
  type ChargeCandidate,
  useLinkCharge,
  usePauseBill,
  useSettleCharge,
} from "@/api/queries";
import { ConfirmCharge } from "@/bills/ConfirmCharge";
import { type AttentionItem, capitalized, keyOf } from "@/bills/month";
import { chargedAmount, chargeVerbs, dueLabel, paymentMode } from "@/bills/schedule";
import { useAnswerCharge } from "@/bills/useAnswerCharge";
import { Money } from "@/components/Money";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Collapse } from "@/components/ui/Collapse";
import { Failure } from "@/components/ui/Failure";
import { cn } from "@/lib/cn";
import { formatIsoDayMonth } from "@/lib/dates";
import { formatMoney } from "@/lib/money";

type Handlers = {
  /** A charge is being answered: the screen follows it where it goes. */
  onAct: (key: string) => void;
  /** Answered with nothing for the server to store. */
  onAnswered: (key: string) => void;
  onEdit: (bill: Bill) => void;
};

/**
 * Everything on the screen that is waiting for its owner, and nothing else.
 *
 * It is the answer to «¿qué tengo que hacer?», so it goes first and it goes
 * away: an empty tray is not drawn at all.
 */
export function AttentionTray({
  items,
  today,
  previous,
  ...handlers
}: Handlers & {
  items: readonly AttentionItem[];
  today: string;
  /** What last month left without an answer, when it left anything. */
  previous: {
    name: string;
    count: number;
    onSee: () => void;
    onLater: () => void;
  } | null;
}) {
  const count = items.length + (previous ? 1 : 0);
  if (count === 0) return null;

  return (
    <section aria-labelledby="bills-attention">
      <Card lift={false} className="px-4 py-2 sm:px-6 sm:py-3">
        <h2
          id="bills-attention"
          className="flex items-center gap-2 pt-2.5 pb-1 font-semibold text-base"
        >
          Necesita tu respuesta
          <span className="rounded-full bg-accent-soft px-2 py-0.5 font-medium text-text text-xs tabular-nums">
            {count}
          </span>
        </h2>
        <ul className="divide-y divide-line">
          {items.map((item) => (
            <li key={item.key} data-flip={item.key} className="relative py-3.5">
              <Item item={item} today={today} {...handlers} />
            </li>
          ))}
          {previous ? (
            <li data-flip="previous-month" className="relative py-3.5">
              <Frame
                name={previous.name}
                why={
                  previous.count === 1
                    ? "Quedó 1 cobro sin responder."
                    : `Quedaron ${previous.count} cobros sin responder.`
                }
              >
                <Button variant="ghost" onClick={previous.onSee}>
                  Ver {previous.name}
                </Button>
                <Button variant="quiet" onClick={previous.onLater}>
                  Ahora no
                </Button>
              </Frame>
            </li>
          ) : null}
        </ul>
      </Card>
    </section>
  );
}

function Item({
  item,
  today,
  ...on
}: Handlers & { item: AttentionItem; today: string }) {
  switch (item.kind) {
    case "overdue":
      return item.candidates.length > 0 ? (
        <Match
          name={item.bill?.name ?? "Factura"}
          occurrence={item.occurrence}
          candidates={item.candidates}
          today={today}
          {...on}
        />
      ) : (
        <Overdue
          bill={item.bill}
          occurrence={item.occurrence}
          today={today}
          onAct={on.onAct}
        />
      );
    case "match":
      return (
        <Match
          name={item.name}
          occurrence={item.occurrence}
          candidates={item.candidates}
          stray={item.stray}
          today={today}
          {...on}
        />
      );
    case "frozen":
      return <Frozen bill={item.bill} onEdit={on.onEdit} />;
    case "settled":
      return <Settled settled={item.settled} itemKey={item.key} {...on} />;
  }
}

/**
 * One item: what it is, what can be answered, and how much.
 *
 * On a wide screen they are three columns, and the same three for every kind
 * of item, so the answers line up under each other and so do the amounts. On a
 * phone the answers go under the text they answer.
 */
function Frame({
  name,
  charge,
  icon: Icon,
  tone = "text-muted",
  why,
  asking = true,
  ref,
  children,
}: {
  name: string;
  charge?: { amount: string; currency: string; direction: string };
  icon?: ComponentType<{ className?: string }>;
  tone?: string;
  why: ReactNode;
  /** Off while a form has taken the place of the buttons. */
  asking?: boolean;
  ref?: Ref<HTMLDivElement>;
  children?: ReactNode;
}) {
  const incoming = charge?.direction === "incoming";

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 sm:grid-cols-[minmax(0,1fr)_auto_8.5rem] sm:gap-x-6">
      <p
        className="truncate font-medium text-base first-letter:uppercase sm:self-end"
        title={name}
      >
        {name}
      </p>
      {charge ? (
        <Money
          amount={charge.amount}
          currency={charge.currency}
          size="sm"
          signed={incoming}
          tone={incoming ? "positive" : "plain"}
          className="text-right sm:col-start-3 sm:row-span-2 sm:row-start-1 sm:self-center"
        />
      ) : null}
      <p
        className={cn(
          "col-span-2 mt-0.5 flex items-start gap-1.5 text-sm sm:col-span-1 sm:col-start-1 sm:self-start",
          tone,
        )}
      >
        {Icon ? (
          <span aria-hidden className="mt-0.5 shrink-0">
            <Icon className="size-3.5" />
          </span>
        ) : null}
        <span className="min-w-0">{why}</span>
      </p>
      {children ? (
        <div className="col-span-2 sm:col-span-1 sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:self-center">
          <Collapse open={asking}>
            <div
              ref={ref}
              className="flex flex-wrap items-center gap-2 pt-3 sm:justify-end sm:pt-0"
            >
              {children}
            </div>
          </Collapse>
        </div>
      ) : null}
    </div>
  );
}

function Overdue({
  bill,
  occurrence,
  today,
  onAct,
}: {
  bill: Bill | undefined;
  occurrence: BillOccurrence;
  today: string;
  onAct: (key: string) => void;
}) {
  const [paying, setPaying] = useState(false);
  const opened = useRef(false);
  const ask = useRef<HTMLDivElement>(null);
  const answer = useAnswerCharge(occurrence, onAct);

  // The buttons and the form take turns, and so does the focus.
  useEffect(() => {
    if (!paying && opened.current) ask.current?.querySelector("button")?.focus();
    opened.current = paying;
  }, [paying]);

  const name = bill?.name ?? "Factura";
  const verb = chargeVerbs(occurrence).settle;

  return (
    <>
      <Frame
        name={name}
        charge={occurrence}
        icon={TriangleAlert}
        tone="text-outgoing"
        why={`${formatIsoDayMonth(occurrence.due_on)}, ${dueLabel(occurrence, today)}`}
        asking={!paying}
        ref={ask}
      >
        <Button
          variant="ghost"
          data-focus
          aria-label={`${verb} ${name}`}
          onClick={() => setPaying(true)}
        >
          {verb}
        </Button>
        <Button
          variant="quiet"
          aria-label={`Este mes no ${name}`}
          busy={answer.doing === "skip" ? "Quitando…" : false}
          onClick={() => answer.run("skip")}
        >
          Este mes no
        </Button>
      </Frame>
      <Collapse open={paying}>
        <div className="max-w-md pt-3">
          <ConfirmCharge
            occurrence={occurrence}
            name={name}
            bankReports={bill ? paymentMode(bill, occurrence.due_on) === "bank" : false}
            busy={answer.doing === "pay"}
            error={answer.error}
            takeFocus
            onCancel={() => setPaying(false)}
            onConfirm={(amount) => answer.run("pay", amount)}
          />
        </div>
      </Collapse>
      {paying ? null : <Failure error={answer.error} />}
    </>
  );
}

/**
 * The charges the app refused to decide on its own.
 *
 * Saying which movement it was **writes nothing**: the money is already in the
 * ledger, and confirming instead would record it a second time.
 */
function Match({
  name,
  occurrence,
  candidates,
  stray = false,
  today,
  onAct,
  onAnswered,
}: Handlers & {
  name: string;
  occurrence: BillOccurrence;
  candidates: readonly ChargeCandidate[];
  stray?: boolean;
  today: string;
}) {
  const link = useLinkCharge();
  const key = keyOf(occurrence);
  const question =
    candidates.length === 1 ? "¿Es este el cobro" : "¿Cuál de estos es el cobro";

  return (
    <>
      <Frame
        name={name}
        charge={occurrence}
        why={`${question} del ${formatIsoDayMonth(occurrence.due_on)}? ${capitalized(dueLabel(occurrence, today))}.`}
      />
      <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {candidates.map((each) => {
          const linking =
            link.isPending && link.variables.movementId === each.movement_id;

          return (
            <li key={each.movement_id}>
              <button
                type="button"
                data-focus
                aria-label={`Es este: ${each.counterparty}, ${formatMoney(each.amount, each.currency)}, ${formatIsoDayMonth(each.occurred_on)}`}
                aria-disabled={link.isPending || undefined}
                onClick={() => {
                  if (link.isPending) return;
                  onAct(key);
                  link
                    .mutateAsync({
                      billId: occurrence.bill_id,
                      period: occurrence.due_on,
                      movementId: each.movement_id,
                    })
                    // One of this month leaves the tray when it comes back paid.
                    .then(() => {
                      if (stray) onAnswered(key);
                    })
                    // A failure is on screen already, through `link.error`.
                    .catch(() => {});
                }}
                className={cn(
                  "press press-wide flex min-h-12 w-full items-center justify-between gap-3 rounded-xl bg-surface-raised px-3.5 py-2 text-left hover:bg-line",
                  link.isPending && !linking && "opacity-50",
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm">{each.counterparty}</span>
                  <span className="block text-faint text-xs">
                    {formatIsoDayMonth(each.occurred_on)},{" "}
                    {each.quality === "certain" ? "cuadra" : "se parece"}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-0.5">
                  <Money
                    amount={each.amount}
                    currency={each.currency}
                    size="sm"
                    className="text-sm"
                  />
                  <span className="inline-flex items-center gap-1 text-cyan text-xs">
                    <Link2 className="size-3" aria-hidden />
                    {linking ? "Enlazando…" : "Es este"}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
        <li>
          <Button
            variant="ghost"
            full
            className="h-full min-h-12 bg-transparent text-muted"
            aria-label={`Ninguno de estos: ${name}`}
            disabled={link.isPending}
            onClick={() => onAnswered(key)}
          >
            {candidates.length === 1 ? "No es este" : "Ninguno de estos"}
          </Button>
        </li>
      </ul>
      <Failure error={link.error} />
    </>
  );
}

/** Neither answer is possible until it has an account: so those are not offered. */
function Frozen({ bill, onEdit }: { bill: Bill; onEdit: (bill: Bill) => void }) {
  const pause = usePauseBill();

  return (
    <>
      <Frame
        name={bill.name}
        charge={bill}
        icon={Snowflake}
        why="Sale de una cuenta cerrada."
      >
        <Button
          variant="ghost"
          data-focus
          aria-label={`Elegir otra cuenta para ${bill.name}`}
          onClick={() => onEdit(bill)}
        >
          Elegir otra cuenta
        </Button>
        <Button
          variant="quiet"
          aria-label={`Pausar ${bill.name}`}
          busy={pause.isPending ? "Pausando…" : false}
          onClick={() => pause.mutate({ billId: bill.id, paused: true })}
        >
          Pausar
        </Button>
      </Frame>
      <Failure error={pause.error} />
    </>
  );
}

/**
 * What this visit settled by itself, with the way back.
 *
 * It says **which** of two things happened, because their undos are not the
 * same: one wrote a movement and moved a balance, the other recognised money
 * that was already there and wrote nothing.
 */
function Settled({
  settled,
  itemKey,
  onAct,
  onAnswered,
}: Handlers & {
  settled: Extract<AttentionItem, { kind: "settled" }>["settled"];
  itemKey: string;
}) {
  const settle = useSettleCharge();
  const { bill, occurrence } = settled;
  const charged = settled.action === "charged";
  const undo = charged ? "Deshacer" : "No era este movimiento";
  const what = charged
    ? "Se cobró sola: quedó un movimiento nuevo."
    : "Ya estaba pagada por un movimiento tuyo. No se escribió nada.";

  return (
    <>
      <Frame
        name={bill.name}
        charge={{ ...occurrence, amount: chargedAmount(occurrence) }}
        icon={Sparkles}
        why={`${formatIsoDayMonth(occurrence.due_on)}. ${what}`}
      >
        <Button
          variant="ghost"
          data-focus
          aria-label={`Está bien ${bill.name}`}
          disabled={settle.isPending}
          onClick={() => onAnswered(itemKey)}
        >
          Está bien
        </Button>
        <Button
          variant="quiet"
          aria-label={`${undo} ${bill.name}`}
          busy={settle.isPending ? "Deshaciendo…" : false}
          onClick={() => {
            onAct(itemKey);
            settle
              .mutateAsync({
                billId: occurrence.bill_id,
                period: occurrence.due_on,
                action: charged ? "unpay" : "unlink",
                currency: occurrence.currency,
              })
              // Said once: paying it again by hand later is not this news.
              .then(() => onAnswered(itemKey))
              // A failure is on screen already, through `settle.error`.
              .catch(() => {});
          }}
        >
          {undo}
        </Button>
      </Frame>
      <Failure error={settle.error} />
    </>
  );
}
