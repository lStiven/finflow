import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Check,
  ChevronDown,
  Landmark,
  Pencil,
  Tag,
  Trash2,
  Undo2,
  Unlink,
} from "lucide-react";
import {
  type ReactNode,
  type SubmitEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { originLabel } from "@/accounts/kinds";
import {
  type Account,
  accountsQuery,
  categoriesQuery,
  financialCatalogQuery,
  type Transaction,
  transactionQuery,
  useConfirmMerchant,
  useDeleteTransaction,
  useEditMerchant,
  useEditTransaction,
  useUndoTransfer,
} from "@/api/queries";
import { Money } from "@/components/Money";
import { AmountField } from "@/components/ui/AmountField";
import { AskFirst } from "@/components/ui/AskFirst";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Collapse } from "@/components/ui/Collapse";
import { Failure } from "@/components/ui/Failure";
import { Field } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { Select } from "@/components/ui/Select";
import { TextArea } from "@/components/ui/TextArea";
import { formatAmountInput, parseAmount } from "@/lib/amount";
import { bringIntoView } from "@/lib/bringIntoView";
import { cn } from "@/lib/cn";
import { assignableAccounts, buildCorrection, DETACH, isEmpty } from "@/lib/correction";
import { formatDateTime, fromLocalInput, toLocalInput } from "@/lib/dates";
import { undoConsequence } from "@/lib/declaring";
import { describeDeletion } from "@/lib/deletion";
import { focusInvalid } from "@/lib/focusInvalid";
import { formatMoney } from "@/lib/money";
import { transferBlurb } from "@/lib/transfers";
import { useReducedMotion } from "@/lib/useReducedMotion";
import { CategoryPicker } from "@/merchants/CategoryPicker";
import { categoryLabels, labelFrom } from "@/merchants/categories";
import { type EntryWrong, entryProblems } from "@/movements/entry";
import { counterpartyRow, movementName } from "@/movements/naming";
import { noteDeleted, toldEntered, wasJustEntered } from "@/movements/outcome";
import { DeclareTransfer } from "@/transfers/DeclareTransfer";

export const Route = createFileRoute("/_app/transacciones/$transactionId")({
  loader: ({ context, params }) =>
    Promise.all([
      context.queryClient.query({
        ...transactionQuery(params.transactionId),
        staleTime: "static",
      }),
      context.queryClient.query({ ...accountsQuery("all"), staleTime: "static" }),
      context.queryClient.query({ ...financialCatalogQuery, staleTime: "static" }),
      context.queryClient.query(categoriesQuery),
    ]),
  component: TransactionScreen,
});

/** Keyed, so that stepping to a transfer's other half starts a clean screen. */
function TransactionScreen() {
  const { transactionId } = Route.useParams();

  return <Movement key={transactionId} transactionId={transactionId} />;
}

/** What the last action did, and which of the rows it changed. */
type Said = { text: string; row: "category" | "account" | null; count: number };

function Movement({ transactionId }: { transactionId: string }) {
  const navigate = useNavigate();
  const { data: movement } = useSuspenseQuery(transactionQuery(transactionId));
  // The movement carries a category value and nothing else, so one this
  // person wrote would read as `custom:mascotas` without the names beside it.
  const { data: categories } = useSuspenseQuery(categoriesQuery);
  const labels = categoryLabels(categories.categories);
  const [changingCategory, setChangingCategory] = useState(false);
  const categoryId = useId();
  const categoryButton = useRef<HTMLButtonElement>(null);
  // Said once, where it happened. Cleared by leaving: it describes this visit,
  // not the movement.
  const [said, setSaid] = useState<Said | null>(() =>
    wasJustEntered(transactionId)
      ? { text: "Quedó registrado.", row: null, count: 0 }
      : null,
  );
  useEffect(() => toldEntered(transactionId), [transactionId]);

  function say(text: string, row: Said["row"] = null) {
    setSaid((was) => ({ text, row, count: (was?.count ?? 0) + 1 }));
  }

  const incoming = movement.direction === "incoming";
  const transfer = movement.transfer;
  const merchant = movement.merchant;
  const counterparty = counterpartyRow(movement);

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
      <Button
        variant="quiet"
        className="-my-3 min-h-11 self-start px-0 py-0 text-xs"
        onClick={() => void navigate({ to: "/transacciones" })}
      >
        <ArrowLeft className="size-3.5" />
        Transacciones
      </Button>

      <header className="flex flex-col items-start gap-2">
        {/* The amount leads for the eye; the name does for whoever moves by
            headings, who has to know whose movement this is. */}
        <h1 className="text-muted text-sm">{movementName(movement)}</h1>
        <Money
          amount={incoming ? movement.amount : `-${movement.amount}`}
          currency={movement.currency}
          signed
          size="lg"
          tone={transfer ? "neutral" : incoming ? "positive" : "plain"}
        />
        <p className="text-faint text-xs">{formatDateTime(movement.occurred_at)}</p>
      </header>

      {said?.count === 0 ? <Done text={said.text} /> : null}

      {transfer ? (
        <TransferPanel
          movement={movement}
          onUndone={() => say("Ya no es un traslado.")}
        />
      ) : null}

      <Card lift={false} className="flex flex-col gap-0 p-0">
        <Row label="Tipo">
          {transfer ? "Traslado entre tus cuentas" : incoming ? "Ingreso" : "Gasto"}
        </Row>
        {counterparty ? (
          <Row label={counterparty.label}>{counterparty.text}</Row>
        ) : null}
        {merchant ? (
          <Row
            label="Comercio"
            below={
              <Collapse open={merchant.needs_review && !changingCategory}>
                <div className="px-5 pb-4">
                  <ReviewMerchant
                    movementId={movement.id}
                    merchant={merchant}
                    labels={labels}
                    onOtherCategory={() => {
                      setChangingCategory(true);
                      categoryButton.current?.focus({ preventScroll: true });
                    }}
                    onReviewed={say}
                  />
                </div>
              </Collapse>
            }
          >
            {/* The merchant's own page, one tap away: its spending, its
                  other names, its movements. */}
            <Link
              to="/comercios/$merchantId"
              params={{ merchantId: merchant.id }}
              search={{ movement: movement.id }}
              className="-my-3 inline-flex min-h-11 items-center gap-1.5 text-right text-cyan transition-colors hover:text-text"
            >
              {merchant.display_name}
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
            {merchant.needs_review ? (
              <span className="ml-2 rounded-full bg-warn/15 px-2 py-0.5 text-[0.625rem] text-warn">
                En revisión
              </span>
            ) : null}
          </Row>
        ) : null}
        {merchant?.category ? (
          <Row
            label="Categoría"
            flash={said?.row === "category" ? said.count : undefined}
            below={
              <Collapse id={categoryId} open={changingCategory}>
                <CategoryChange
                  movementId={movement.id}
                  merchant={merchant}
                  labels={labels}
                  onClose={() => {
                    setChangingCategory(false);
                    categoryButton.current?.focus({ preventScroll: true });
                  }}
                  onSaved={(label) => {
                    setChangingCategory(false);
                    say(`${merchant.display_name} ahora es ${label}.`, "category");
                  }}
                />
              </Collapse>
            }
          >
            <button
              ref={categoryButton}
              type="button"
              onClick={() => setChangingCategory((is) => !is)}
              aria-expanded={changingCategory}
              aria-controls={categoryId}
              className="press -my-3 inline-flex min-h-11 items-center gap-1.5 text-right hover:text-cyan"
            >
              {labelFrom(labels, merchant.category)}
              <ChevronDown
                className={cn(
                  "chevron-turn size-3.5 text-faint",
                  changingCategory && "rotate-180",
                )}
                aria-hidden
              />
              <span className="sr-only">(cambiar)</span>
            </button>
          </Row>
        ) : null}
        <Row
          label="Cuenta"
          flash={said?.row === "account" ? said.count : undefined}
          below={
            <Collapse open={!movement.account_id}>
              <div className="px-5 pb-4">
                <Unassigned
                  movement={movement}
                  onAssigned={(text) => say(text, "account")}
                />
              </div>
            </Collapse>
          }
        >
          {movement.account_id ? (
            <AccountName accountId={movement.account_id} />
          ) : (
            <span className="text-warn">Sin asignar</span>
          )}
        </Row>
        <Row label="Origen">
          {/* Every origin by name: a confirmed bill read as «Alerta del
                banco» when this only knew two of the four. */}
          {transfer?.basis === "counterpart"
            ? "Escrito por Finflow al marcar el traslado"
            : originLabel(movement.origin)}
        </Row>
        {movement.bank ? <Row label="Banco">{movement.bank}</Row> : null}
        {movement.note ? <Row label="Nota">{movement.note}</Row> : null}
      </Card>

      {said && said.count > 0 ? <Done key={said.count} text={said.text} /> : null}

      <Stated movement={movement} />

      {transfer ? null : (
        <DeclareTransfer
          movement={movement}
          onDeclared={() => say("Quedó marcado como traslado.")}
        />
      )}

      <Correct movement={movement} onSaved={() => say("Cambios guardados.")} />
      <DeleteSection movement={movement} />
    </div>
  );
}

/** What just happened, beside what it changed. The focus goes to it. */
function Done({ text }: { text: string }) {
  const box = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as it appears
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
    // The form it answers is still folding away above or below it.
    const timer = window.setTimeout(
      () => {
        if (box.current) bringIntoView(box.current, reduced);
      },
      reduced ? 0 : 380,
    );
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div ref={box} role="status" tabIndex={-1} className="focus:outline-none">
      <Notice tone="success" icon={Check} title={text} className="rise" />
    </div>
  );
}

/** Correcting it, folded under its own button at the foot of the screen. */
function Correct({
  movement,
  onSaved,
}: {
  movement: Transaction;
  onSaved: () => void;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // Each opening starts from what the movement says by then.
  const [opening, setOpening] = useState(0);

  return (
    <Card lift={false} className="p-0">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          if (!open) setOpening((count) => count + 1);
          setOpen(!open);
        }}
        className="press press-wide flex min-h-13 w-full items-center gap-3 rounded-card px-5 text-left text-sm hover:bg-surface-raised"
      >
        <Pencil className="size-4 shrink-0 text-muted" aria-hidden />
        <span className="flex-1">Corregir</span>
        <ChevronDown
          className={cn("chevron-turn size-4 text-faint", open && "rotate-180")}
          aria-hidden
        />
      </button>
      <Collapse id={id} open={open}>
        <EditForm
          key={opening}
          movement={movement}
          onCancel={() => {
            setOpen(false);
            button.current?.focus({ preventScroll: true });
          }}
          onSaved={() => {
            setOpen(false);
            onSaved();
          }}
        />
      </Collapse>
    </Card>
  );
}

/**
 * A merchant Finflow guessed, answered where the movement is being read.
 *
 * It used to be a pill saying «En revisión» and nothing else: the answer
 * lived on the merchants screen, so checking one movement meant finding its
 * merchant there and coming back to see it had taken. The same two answers
 * the queue gives are offered here — «Está bien», or another category, which
 * counts as reviewed too — and the merchant's own page for anything more,
 * a wrong name or two merchants that are one.
 */
function ReviewMerchant({
  movementId,
  merchant,
  labels,
  onOtherCategory,
  onReviewed,
}: {
  movementId: string;
  merchant: NonNullable<Transaction["merchant"]>;
  labels: Record<string, string>;
  onOtherCategory: () => void;
  onReviewed: (message: string) => void;
}) {
  const confirm = useConfirmMerchant(merchant.id);
  const client = useQueryClient();

  async function onConfirm() {
    if (confirm.isPending) return;
    try {
      await confirm.mutateAsync();
      // Re-read before saying so, like a category change: otherwise the
      // pill above still reads «En revisión» until the refetch lands.
      await client.refetchQueries({ queryKey: transactionQuery(movementId).queryKey });
      onReviewed(`${merchant.display_name} quedó revisado.`);
    } catch {
      // `confirm.error` carries it, shown below.
    }
  }

  return (
    <Notice
      tone="warn"
      icon={Tag}
      title={`Finflow dedujo este comercio: «${merchant.display_name}»`}
    >
      <p>
        Categoría: {labelFrom(labels, merchant.category)}. ¿Está bien? Lo que decidas
        vale para todos sus movimientos.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          className="min-h-11 py-2 text-xs"
          busy={confirm.isPending ? "Guardando…" : false}
          onClick={() => void onConfirm()}
        >
          <Check className="size-3.5 text-incoming" aria-hidden />
          Está bien
        </Button>
        <Button
          variant="ghost"
          className="min-h-11 py-2 text-xs"
          disabled={confirm.isPending}
          onClick={onOtherCategory}
        >
          <Tag className="size-3.5" aria-hidden />
          Otra categoría
        </Button>
        <Link
          to="/comercios/$merchantId"
          params={{ merchantId: merchant.id }}
          search={{ movement: movementId }}
          className="-my-2 inline-flex min-h-11 items-center gap-1.5 text-cyan text-xs hover:underline"
        >
          Revisar el comercio
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </div>
      <Failure error={confirm.error} />
    </Notice>
  );
}

/**
 * A movement with no account, and the way out of that from right here.
 *
 * It used to be a faint sentence at the foot of the screen saying the state
 * and not the remedy. The remedy is one choice — which account — so the choice
 * is offered in place. The lasting fix is linking the card, which only an
 * alert's movement has; a hand-written one never had a card to link.
 */
function Unassigned({
  movement,
  onAssigned,
}: {
  movement: Transaction;
  onAssigned: (message: string) => void;
}) {
  const { data: accounts } = useSuspenseQuery(accountsQuery("all"));
  const edit = useEditTransaction(movement.id);
  const options = assignableAccounts(movement, accounts.accounts);
  const [chosen, setChosen] = useState("");
  const fromAlert = movement.origin === "bank_alert";

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!chosen || edit.isPending) return;
    try {
      await edit.mutateAsync({ account_id: chosen, detach: false });
      const name =
        options.find((account) => account.id === chosen)?.name ?? "la cuenta";
      onAssigned(`Quedó en ${name}, y su saldo ya lo cuenta.`);
    } catch {
      // `edit.error` carries it, shown below.
    }
  }

  return (
    <Notice tone="warn" icon={Unlink} title="No está en ninguna cuenta">
      <p>No mueve ningún saldo hasta que le digas de cuál es.</p>

      {/* A transfer's legs are moved through «Corregir», which knows the
          rules of a pair; this shortcut is for a plain movement. */}
      {movement.transfer ? null : options.length > 0 ? (
        <form
          onSubmit={onSubmit}
          className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end"
        >
          <div className="min-w-0 flex-1">
            <Select
              label="Asignar a"
              placeholder="Elige una cuenta"
              value={chosen}
              onChange={(event) => setChosen(event.target.value)}
              options={options.map((account) => ({
                value: account.id,
                label: account.name,
              }))}
            />
          </div>
          <Button
            type="submit"
            disabled={!chosen}
            busy={edit.isPending ? "Asignando…" : false}
          >
            Asignar
          </Button>
        </form>
      ) : (
        <p className="mt-2">
          No tienes una cuenta abierta en {movement.currency}.{" "}
          <Link to="/cuentas/nueva" className="text-cyan hover:underline">
            Declara una
          </Link>{" "}
          y podrás asignarlo.
        </p>
      )}

      <Failure error={edit.error} />

      {fromAlert ? (
        <p className="mt-3 text-faint text-xs">
          Si llegan más de esa tarjeta,{" "}
          <Link to="/cuentas" className="text-cyan hover:underline">
            enlázala en Cuentas
          </Link>{" "}
          y caerán solos en su cuenta.
        </p>
      ) : null}
    </Notice>
  );
}

/**
 * Changing the category from the movement that made somebody want to.
 *
 * The category belongs to the merchant, not to this one movement, so saving
 * here relabels every movement of that merchant — and the screen says so
 * before the button rather than after.
 */
function CategoryChange({
  movementId,
  merchant,
  labels,
  onClose,
  onSaved,
}: {
  movementId: string;
  merchant: NonNullable<Transaction["merchant"]>;
  labels: Record<string, string>;
  onClose: () => void;
  onSaved: (label: string) => void;
}) {
  const client = useQueryClient();
  const edit = useEditMerchant(merchant.id);
  const [category, setCategory] = useState(merchant.category);
  const changed = category !== merchant.category;

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!changed || edit.isPending) return;
    try {
      await edit.mutateAsync({ category });
      // The movement carries its merchant's category, so it is re-read before
      // saying it changed: otherwise «ahora es Restaurantes» sits above a row
      // still reading the old one until the refetch lands.
      await client.refetchQueries({ queryKey: transactionQuery(movementId).queryKey });
      onSaved(labelFrom(labels, category));
    } catch {
      // `edit.error` carries it, shown below.
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4 px-5 pt-1 pb-5">
      <CategoryPicker value={category} onChange={setCategory} />

      <p className="text-faint text-xs">
        Es del comercio: sus otros movimientos también la toman.{" "}
        <Link
          to="/comercios/$merchantId"
          params={{ merchantId: merchant.id }}
          search={{ movement: movementId }}
          className="text-cyan hover:underline"
        >
          Ver el comercio
        </Link>
      </p>

      <Failure error={edit.error} />

      <div className="flex gap-3">
        <Button type="button" variant="ghost" full onClick={onClose}>
          Cancelar
        </Button>
        <Button
          type="submit"
          full
          disabled={!changed}
          busy={edit.isPending ? "Guardando…" : false}
        >
          Guardar
        </Button>
      </div>
    </form>
  );
}

function Row({
  label,
  children,
  below,
  flash,
}: {
  label: string;
  children: ReactNode;
  /** What the row opens under itself. */
  below?: ReactNode;
  /** Set once the value has just changed, and different each time it does. */
  flash?: number;
}) {
  return (
    <div className="border-line/60 border-b last:border-0">
      <div className="flex items-start justify-between gap-4 px-5 py-3">
        <span className="text-muted text-sm">{label}</span>
        <span
          className={cn(
            "min-w-0 break-words text-right text-sm",
            flash !== undefined && "relative",
          )}
        >
          {/* Its own element, so that the value keeps the focus it may hold. */}
          {flash !== undefined ? (
            <span
              key={flash}
              aria-hidden
              className="arrived pointer-events-none absolute inset-0"
            />
          ) : null}
          {children}
        </span>
      </div>
      {below}
    </div>
  );
}

function AccountName({ accountId }: { accountId: string }) {
  const { data } = useSuspenseQuery(accountsQuery("all"));
  const account = data.accounts.find((candidate) => candidate.id === accountId);
  return <>{account?.name ?? accountId}</>;
}

/**
 * What the bank's own alert said, when it is no longer what the movement says.
 *
 * A correction overwrites the figure but never the record of what arrived —
 * this is the difference between a ledger and a notepad, and it is the only
 * place the original survives.
 */
function Stated({ movement }: { movement: Transaction }) {
  const stated = movement.stated;
  if (!stated) return null;

  const changed =
    stated.amount !== movement.amount ||
    stated.counterparty !== movement.counterparty ||
    stated.currency !== movement.currency ||
    stated.occurred_at !== movement.occurred_at;
  if (!changed) return null;

  return (
    <Card glow="cyan" lift={false} className="flex flex-col gap-3 border-dashed">
      <div className="flex items-center gap-2">
        <Landmark className="size-4 text-faint" aria-hidden />
        <h2 className="font-medium text-sm">Lo que dijo el banco</h2>
      </div>
      <p className="text-faint text-xs">
        Corregiste este movimiento. Esto es lo que llegó en la alerta original.
      </p>
      <dl className="flex flex-col gap-1 text-sm">
        <Pair label="Monto">
          <Money amount={stated.amount} currency={stated.currency} size="sm" />
        </Pair>
        <Pair label="Contraparte">{stated.counterparty}</Pair>
        <Pair label="Fecha">{formatDateTime(stated.occurred_at)}</Pair>
      </dl>
    </Card>
  );
}

function Pair({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

function EditForm({
  movement,
  onCancel,
  onSaved,
}: {
  movement: Transaction;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const { data: accounts } = useSuspenseQuery(accountsQuery("all"));
  const { data: catalog } = useSuspenseQuery(financialCatalogQuery);
  const edit = useEditTransaction(movement.id);
  const form = useRef<HTMLFormElement>(null);

  const shownAmount = formatAmountInput(movement.amount);
  const [amount, setAmount] = useState(shownAmount);
  const [counterparty, setCounterparty] = useState(movement.counterparty);
  const [currency, setCurrency] = useState(movement.currency);
  const [occurredAt, setOccurredAt] = useState(toLocalInput(movement.occurred_at));
  const [account, setAccount] = useState(movement.account_id ?? "");
  const [note, setNote] = useState(movement.note ?? "");
  const [wrong, setWrong] = useState<EntryWrong>({});

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (edit.isPending) return;

    const found = pairedTransfer
      ? {}
      : entryProblems({
          kind: movement.direction === "incoming" ? "incoming" : "outgoing",
          amount,
          counterparty,
          occurredAt,
          from: "",
          to: "",
        });
    setWrong(found);
    if (Object.keys(found).length > 0) {
      focusInvalid(form.current);
      return;
    }

    const body = buildCorrection(
      movement,
      {
        // Untouched, it is the stored figure and not a new way of writing it.
        amount:
          amount === shownAmount
            ? movement.amount
            : (parseAmount(amount) ?? movement.amount),
        counterparty,
        currency,
        occurredAt,
        account,
        note,
      },
      toLocalInput(movement.occurred_at),
      fromLocalInput(occurredAt) ?? movement.occurred_at,
    );

    if (isEmpty(body)) {
      onCancel();
      return;
    }

    try {
      await edit.mutateAsync(body);
      onSaved();
    } catch {
      // `edit.error` carries it, shown below.
    }
  }

  /*
   * A *pair* states one movement across two rows, and this screen holds one of
   * them: correcting the amount or the date here would leave the two
   * describing different movements on two balances. The API refuses that with
   * a 409, so the fields are not offered rather than offered and rejected.
   *
   * A lone leg is not that case and the API knows it — there is no second row
   * to fall out of step with, so it answers 200 and moves the one balance.
   * Gating on `external` rather than on being a transfer at all is what keeps
   * this screen from hiding fields the backend would have accepted.
   */
  const leg = movement.transfer ?? null;
  const pairedTransfer = leg !== null && !leg.external;

  /*
   * Detaching a leg entered by hand — alone, or half of a pair between two
   * accounts — is refused with a 409: it states that a balance moved, and it
   * names no instrument, so nothing would ever adopt it back. The API says
   * which movements those are rather than this screen guessing from
   * `external`. Moving it to another account stays allowed, which is what a
   * leg entered against the wrong card actually needs.
   */
  const canDetach = Boolean(movement.account_id) && movement.detachable;

  return (
    <form
      ref={form}
      noValidate
      onSubmit={onSubmit}
      className="flex flex-col gap-5 px-5 pt-1 pb-5"
    >
      {pairedTransfer ? (
        <p className="rounded-xl border border-line bg-ink p-3.5 text-faint text-xs leading-relaxed">
          Este movimiento es una mitad de un traslado entre tus cuentas, así que el
          monto y la fecha no se corrigen por separado: las dos mitades dicen lo mismo.
          Lo que sí puedes cambiar es en qué cuenta queda y la nota.
        </p>
      ) : null}

      {pairedTransfer ? null : (
        <>
          <Field
            label="Contraparte"
            required
            maxLength={512}
            value={counterparty}
            error={wrong.counterparty}
            onChange={(event) => {
              setCounterparty(event.target.value);
              setWrong((was) => ({ ...was, counterparty: undefined }));
            }}
          />

          <div className="grid gap-5 sm:grid-cols-2">
            <AmountField
              label="Monto"
              value={amount}
              error={wrong.amount}
              onChange={(value) => {
                setAmount(value);
                setWrong((was) => ({ ...was, amount: undefined }));
              }}
            />
            <Select
              label="Moneda"
              value={currency}
              onChange={(event) => setCurrency(event.target.value)}
              options={catalog.currencies}
            />
          </div>

          <Field
            label="Fecha y hora"
            type="datetime-local"
            value={occurredAt}
            error={wrong.occurredAt}
            onChange={(event) => {
              setOccurredAt(event.target.value);
              setWrong((was) => ({ ...was, occurredAt: undefined }));
            }}
          />
        </>
      )}

      <Select
        label="Cuenta"
        hint={
          leg?.external === true
            ? "Cambiarla mueve el saldo de las dos. Un traslado no puede quedarse sin cuenta."
            : movement.account_id
              ? "Quitarla la deja sin asignar y ajusta el saldo de la cuenta actual."
              : "Asignarla es retroactivo: mueve el saldo de esa cuenta."
        }
        value={account}
        onChange={(event) => setAccount(event.target.value)}
        placeholder={movement.account_id ? undefined : "Sin asignar"}
        options={[
          ...accounts.accounts.map((candidate) => ({
            value: candidate.id,
            label: candidate.name,
          })),
          ...(canDetach ? [{ value: DETACH, label: "Quitar de la cuenta" }] : []),
        ]}
      />

      <TextArea
        label="Nota"
        maxLength={512}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />

      {account === DETACH ? (
        <p className="flex items-start gap-2 text-faint text-xs">
          <Unlink className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Quedará registrado y visible, fuera de todo saldo, hasta que lo asignes a otra
          cuenta.
        </p>
      ) : null}

      <Failure error={edit.error} />

      <div className="flex gap-3">
        <Button type="button" variant="ghost" full onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="submit" full busy={edit.isPending ? "Guardando…" : false}>
          Guardar
        </Button>
      </div>
    </form>
  );
}

/**
 * Erasing a movement, and saying what that does before it does it.
 *
 * Deleting is the only action on this screen that cannot be undone, and the
 * only one whose effect is not visible from the button: what happens depends
 * on where the movement sits and what kind of movement it is. So the
 * confirmation is not a generic "¿seguro?" — it is the specific consequence,
 * built by `describeDeletion` from this movement, and the button itself
 * promises the right number of rows so nobody confirms one and loses two.
 *
 * On success the list says it: the row is gone, so there is no screen left
 * here to report onto.
 */
function DeleteSection({ movement }: { movement: Transaction }) {
  const navigate = useNavigate();
  const { data: accounts } = useSuspenseQuery(accountsQuery("all"));
  const remove = useDeleteTransaction(movement.id);
  const account: Account | undefined = accounts.accounts.find(
    (candidate) => candidate.id === movement.account_id,
  );
  const consequence = describeDeletion(movement, account);

  return (
    <AskFirst
      full
      className="text-outgoing hover:brightness-110"
      label={
        <>
          <Trash2 className="size-3.5" aria-hidden />
          Eliminar movimiento
        </>
      }
      question={
        consequence.rows === 2
          ? "¿Eliminar las dos mitades del traslado?"
          : "¿Eliminar este movimiento?"
      }
      yes={
        <>
          <Trash2 className="size-3.5" aria-hidden />
          {consequence.confirm}
        </>
      }
      working="Eliminando…"
      onYes={async () => {
        await remove.mutateAsync();
        noteDeleted(
          `${movementName(movement)}, ${formatMoney(movement.amount, movement.currency)}`,
        );
        await navigate({ to: "/transacciones" });
      }}
    >
      <ul className="flex flex-col gap-2">
        <Consequence>{consequence.balance}</Consequence>
        <Consequence>{consequence.totals}</Consequence>
        {consequence.transfer ? (
          <Consequence>{consequence.transfer}</Consequence>
        ) : null}
      </ul>
      <p className="text-faint text-xs leading-relaxed">{consequence.instead}</p>
    </AskFirst>
  );
}

function Consequence({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-outgoing" />
      <span className="min-w-0">{children}</span>
    </li>
  );
}

/**
 * The half of the screen that only a transfer has.
 *
 * It answers the two questions this movement raises and nothing else does:
 * why the amount is not spending, and where its other half is. The link is
 * the point — a balance that fell and a debt that fell are one event, and
 * being able to step between them is what makes that legible.
 */
function TransferPanel({
  movement,
  onUndone,
}: {
  movement: Transaction;
  onUndone: () => void;
}) {
  const transfer = movement.transfer;
  if (!transfer) return null;

  return (
    <Card glow="violet" lift={false} className="flex items-start gap-3.5">
      <span
        aria-hidden
        className="grid size-10 shrink-0 place-items-center rounded-xl bg-violet/12 text-violet ring-1 ring-violet/25"
      >
        <ArrowLeftRight className="size-4" />
      </span>

      <div className="min-w-0 flex-1">
        <p className="font-medium text-sm">
          {transfer.external
            ? "Traslado desde fuera de Finflow"
            : "Traslado entre tus cuentas"}
        </p>
        <p className="mt-1 text-muted text-sm leading-relaxed">
          {transferBlurb(transfer)} Tu patrimonio no cambió: la plata sigue siendo tuya,
          solo cambió de lado.
        </p>
        {/*
         * Only a pair has a row to step to. On a lone leg the other side is
         * not a movement here at all, so the link would go nowhere — and
         * `counterpart_movement_id` is null, which is what `external` is for.
         */}
        {transfer.counterpart_movement_id === null ? (
          <p className="mt-2 text-faint text-xs leading-relaxed">
            La otra mitad está en {movement.counterparty}, que no lleva Finflow. Por eso
            solo ves este lado.
          </p>
        ) : (
          <Link
            to="/transacciones/$transactionId"
            params={{ transactionId: transfer.counterpart_movement_id }}
            className="inline-flex min-h-11 items-center gap-1.5 text-sm text-violet transition-colors hover:text-text"
          >
            Ver la otra mitad
            <ArrowLeftRight className="size-3.5" />
          </Link>
        )}
        {transfer.basis !== "stated" ? (
          <UndoDeclaration movement={movement} onUndone={onUndone} />
        ) : null}
      </div>
    </Card>
  );
}

/**
 * Taking back a transfer its owner declared after the fact.
 *
 * Only offered on those: a transfer an alert stated has no earlier version to
 * go back to. What undoing does depends on the other side — erased if Finflow
 * wrote it, put back if it was a movement of its own — so that side is read
 * before the promise is made. Undone from the side Finflow wrote, this screen's
 * movement no longer exists, and the reader is taken to the one that stayed.
 */
function UndoDeclaration({
  movement,
  onUndone,
}: {
  movement: Transaction;
  onUndone: () => void;
}) {
  const navigate = useNavigate();
  const transfer = movement.transfer;
  const other = transfer?.counterpart_movement_id ?? null;
  const {
    data: counterpart,
    isPending: reading,
    isError: unreadable,
  } = useQuery({
    ...transactionQuery(other ?? ""),
    enabled: other !== null,
  });
  const { data: accounts } = useSuspenseQuery(accountsQuery("all"));
  const undo = useUndoTransfer(movement.id);

  // Undefined while the other side is unknown: the sentence below must not
  // promise that no balance moves before it knows whether one will.
  const written =
    other === null
      ? null
      : unreadable || counterpart === undefined
        ? undefined
        : counterpart.transfer?.basis === "counterpart"
          ? (accounts.accounts.find((account) => account.id === counterpart.account_id)
              ?.name ?? "la otra cuenta")
          : null;
  const waiting = other !== null && reading && !unreadable;

  return (
    <AskFirst
      tone="warn"
      className="px-0"
      label={
        <>
          <Undo2 className="size-3.5" aria-hidden />
          Deshacer traslado
        </>
      }
      question="¿Deshacer el traslado?"
      yes="Sí, deshacer"
      working="Deshaciendo…"
      ready={!waiting}
      onYes={async () => {
        const result = await undo.mutateAsync();
        if (result.erased.includes(movement.id) && other !== null) {
          await navigate({
            to: "/transacciones/$transactionId",
            params: { transactionId: other },
            replace: true,
          });
          return;
        }
        onUndone();
      }}
    >
      {undoConsequence(movement, written)}
    </AskFirst>
  );
}
