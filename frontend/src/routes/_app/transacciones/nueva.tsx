import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  ChevronDown,
  Landmark,
  Mail,
  Wallet,
} from "lucide-react";
import { type SubmitEvent, useId, useRef, useState } from "react";
import {
  accountsQuery,
  categoriesQuery,
  financialCatalogQuery,
  useCreateTransaction,
  useCreateTransferLeg,
} from "@/api/queries";
import { AmountField } from "@/components/ui/AmountField";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Collapse } from "@/components/ui/Collapse";
import { Failure } from "@/components/ui/Failure";
import { Field } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { Select } from "@/components/ui/Select";
import { Tabs } from "@/components/ui/Tabs";
import { TextArea } from "@/components/ui/TextArea";
import { parseAmount } from "@/lib/amount";
import { cn } from "@/lib/cn";
import { fromLocalInput, nowInSeconds, toLocalInput } from "@/lib/dates";
import { focusInvalid } from "@/lib/focusInvalid";
import { CategoryPicker } from "@/merchants/CategoryPicker";
import { type EntryKind, type EntryWrong, entryProblems } from "@/movements/entry";
import { noteEntered } from "@/movements/outcome";
import { OUTSIDE, resolveSides, sameBank, UNNAMED_OUTSIDE } from "@/transfers/sides";

export const Route = createFileRoute("/_app/transacciones/nueva")({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.query({ ...accountsQuery("open"), staleTime: "static" }),
      context.queryClient.query({ ...financialCatalogQuery, staleTime: "static" }),
      context.queryClient.query(categoriesQuery),
    ]),
  component: NewTransactionScreen,
});

const KINDS = [
  { value: "outgoing", label: "Gasto" },
  { value: "incoming", label: "Ingreso" },
  { value: "transfer", label: "Traslado" },
] as const;

function NewTransactionScreen() {
  const navigate = useNavigate();
  const { data: accounts } = useSuspenseQuery(accountsQuery("open"));
  const { data: catalog } = useSuspenseQuery(financialCatalogQuery);
  const create = useCreateTransaction();
  const createTransfer = useCreateTransferLeg();

  const [kind, setKind] = useState<EntryKind>("outgoing");
  // Each an account id, `OUTSIDE`, or empty until chosen.
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [outsideName, setOutsideName] = useState("");
  const [amount, setAmount] = useState("");
  const [counterparty, setCounterparty] = useState("");
  const [occurredAt, setOccurredAt] = useState(() => toLocalInput(nowInSeconds()));
  const [accountId, setAccountId] = useState("");
  const [currency, setCurrency] = useState("COP");
  const [bank, setBank] = useState("");
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const [more, setMore] = useState(false);
  const moreId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [wrong, setWrong] = useState<EntryWrong>({});
  // Saved, and on the way to the movement: the button must not come back to
  // life over a form that has already been recorded once.
  const [leaving, setLeaving] = useState(false);

  const isTransfer = kind === "transfer";
  const saving = create.isPending || createTransfer.isPending || leaving;
  const failure = isTransfer ? createTransfer.error : create.error;

  const right = (field: keyof EntryWrong) =>
    setWrong((was) => ({ ...was, [field]: undefined }));

  async function save(sent: string, occurred_at: number): Promise<{ id: string }> {
    const common = {
      // Text all the way: a float would lose cents on the way out.
      amount: sent,
      occurred_at,
      currency: currency as "COP" | "USD",
      note: note.trim() || null,
    };

    if (kind !== "transfer") {
      return create.mutateAsync({
        ...common,
        direction: kind,
        counterparty: counterparty.trim(),
        // Null and not empty: no account is «unassigned», a real state, and an
        // empty string is not a valid identifier.
        account_id: accountId || null,
        bank: bank.trim(),
        // What this counterparty is, not what this one movement is. Without it
        // the movement falls in the bucket every breakdown leaves out.
        category: category || null,
      });
    }

    // Another endpoint, because it is another fact. A transfer takes a `role`
    // instead of a direction: a form free to pair `source` with an incoming
    // movement is one free to record a payment that *raises* what is owed.
    const sides = resolveSides(from, to, outsideName);
    if (!sides.ok) throw new Error(sides.error);

    return createTransfer.mutateAsync({
      ...common,
      ...sides.body,
      // A label, not part of which balance moved; a pair takes each account's.
      bank: "",
    });
  }

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    const found = entryProblems({ kind, amount, counterparty, occurredAt, from, to });
    setWrong(found);
    const sent = parseAmount(amount);
    const occurred = fromLocalInput(occurredAt);
    if (Object.keys(found).length > 0 || sent === null || occurred === null) {
      focusInvalid(form.current);
      return;
    }

    try {
      const created = await save(sent, occurred);
      setLeaving(true);
      noteEntered(created.id);
      await navigate({
        to: "/transacciones/$transactionId",
        params: { transactionId: created.id },
        replace: true,
      });
    } catch {
      // The mutation carries what the server said, shown below.
    }
  }

  const noAccounts = accounts.accounts.length === 0;
  const accountOf = (id: string) =>
    accounts.accounts.find((account) => account.id === id);
  const nameOf = (id: string) => accountOf(id)?.name ?? "";
  // Watched, never counted: the API records the side leaving as spending.
  const paysWatchedDebt =
    accountOf(to)?.informational === true && accountOf(from)?.informational === false;

  /** Every account but the one on the other side, and «Otro» unless it is. */
  function sideOptions(other: string) {
    return [
      ...accounts.accounts
        .filter((account) => account.id !== other)
        .map((account) => ({ value: account.id, label: account.name })),
      ...(other === OUTSIDE
        ? []
        : [{ value: OUTSIDE, label: "Otro (fuera de Finflow)" }]),
    ];
  }

  // An account holds one currency and refuses any other, so choosing one
  // sets it rather than leaving a mismatch to be refused on save.
  function chooseSide(value: string, set: (value: string) => void) {
    set(value);
    right("from");
    right("to");
    const account = accountOf(value);
    if (account) setCurrency(account.currency);
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
      <header className="flex flex-col gap-3">
        <Button
          variant="quiet"
          className="-my-3 min-h-11 self-start px-0 py-0 text-xs"
          onClick={() => void navigate({ to: "/transacciones" })}
        >
          <ArrowLeft className="size-3.5" />
          Transacciones
        </Button>
        <div>
          <h1 className="font-semibold text-2xl tracking-tight">Nueva transacción</h1>
          <p className="mt-1 text-muted text-sm">
            Para el efectivo y lo que el banco no avisa por correo. Todo lo demás llega
            solo.
          </p>
        </div>
      </header>

      <Card lift={false}>
        {/* Spaced by each piece and not by the form: a folded one would
            otherwise leave its gap behind. */}
        <form ref={form} noValidate onSubmit={onSubmit} className="flex flex-col">
          <Tabs label="Tipo" value={kind} options={KINDS} onChange={setKind} />

          <div className="pt-5">
            <AmountField
              label={currency === "COP" ? "Monto" : `Monto en ${currency}`}
              required
              placeholder="0"
              value={amount}
              error={wrong.amount}
              onChange={(value) => {
                setAmount(value);
                right("amount");
              }}
            />
          </div>

          <Collapse open={!isTransfer}>
            <div className="pt-5">
              <Field
                label="Descripción"
                required
                maxLength={512}
                placeholder="Supermercado La Torre"
                hint="Quién cobró o pagó. Es lo que se usa para reconocer el comercio."
                value={counterparty}
                error={wrong.counterparty}
                onChange={(event) => {
                  setCounterparty(event.target.value);
                  right("counterparty");
                }}
              />
            </div>
          </Collapse>

          <Collapse open={isTransfer}>
            <div className="flex flex-col gap-5 pt-5">
              <Notice
                icon={ArrowLeftRight}
                title="No es gasto ni ingreso: la plata solo cambia de lugar"
              >
                Elige de dónde salió y a dónde llegó. Pagar la tarjeta desde tus ahorros
                baja las dos cosas: lo que tienes en la cuenta y lo que debes en la
                tarjeta. Si un lado no está en Finflow —otro banco, Nequi, efectivo—,
                elige «Otro».
              </Notice>

              {noAccounts ? (
                <Notice tone="warn" icon={Wallet} title="Primero declara una cuenta">
                  Un traslado mueve el saldo de al menos una cuenta tuya, y todavía no
                  tienes ninguna.{" "}
                  <Link to="/cuentas/nueva" className="font-medium underline">
                    Declarar una cuenta
                  </Link>
                </Notice>
              ) : null}

              <Select
                label="¿De dónde salió la plata?"
                required
                placeholder="Elige el origen"
                value={from}
                error={wrong.from}
                onChange={(event) => chooseSide(event.target.value, setFrom)}
                options={sideOptions(to)}
              />
              <Select
                label="¿A dónde llegó?"
                required
                placeholder="Elige el destino"
                hint="Si pagaste una tarjeta o un crédito, elígelo aquí: su deuda baja."
                value={to}
                error={wrong.to}
                onChange={(event) => chooseSide(event.target.value, setTo)}
                options={sideOptions(from)}
              />

              {from === OUTSIDE || to === OUTSIDE ? (
                <Field
                  label={
                    from === OUTSIDE
                      ? "¿Cómo se llama el origen? (opcional)"
                      : "¿Cómo se llama el destino? (opcional)"
                  }
                  maxLength={512}
                  placeholder="Nequi, efectivo, Davivienda…"
                  hint={`Así se verá en el movimiento. Si lo dejas vacío, queda como «${UNNAMED_OUTSIDE}».`}
                  value={outsideName}
                  onChange={(event) => setOutsideName(event.target.value)}
                />
              ) : null}

              {/* What the API does with a cuota, said before it is saved:
                    the side leaving comes back as spending, not a traslado. */}
              {paysWatchedDebt ? (
                <Notice icon={Landmark} title="La cuota cuenta como gasto">
                  Un crédito o una hipoteca se vigila pero no se suma, así que la cuota
                  se cuenta donde sale: en {nameOf(from)} queda como gasto, y en{" "}
                  {nameOf(to)} baja la deuda.
                </Notice>
              ) : null}

              {/* The pair Finflow writes from that bank's own alert has an
                    identity of its own, so typing it here as well would count
                    the payment twice. Said, not blocked: the alert may never
                    come. */}
              {sameBank(from, to, accounts.accounts) ? (
                <Notice
                  tone="warn"
                  icon={Mail}
                  title="Las dos cuentas son del mismo banco"
                >
                  Si el banco te avisa este pago por correo, Finflow ya lo registra
                  solo, en las dos cuentas. Escríbelo aquí solo si ese correo no te
                  llega; si no, quedará contado dos veces.
                </Notice>
              ) : null}
            </div>
          </Collapse>

          <div className="pt-5">
            <Field
              label="Fecha y hora"
              type="datetime-local"
              required
              value={occurredAt}
              error={wrong.occurredAt}
              onChange={(event) => {
                setOccurredAt(event.target.value);
                right("occurredAt");
              }}
            />
          </div>

          {/* Not on a traslado: its accounts are the two sides above, and it
                is deliberately neither spending nor income, so there is no
                category bucket for it to fall in and no comercio to create. */}
          <Collapse open={!isTransfer}>
            <div className="flex flex-col gap-5 pt-5">
              <Select
                label="Cuenta"
                placeholder="Sin asignar"
                hint="Dejarla sin asignar es válido: se adopta sola cuando declares la cuenta."
                value={accountId}
                onChange={(event) => chooseSide(event.target.value, setAccountId)}
                options={accounts.accounts.map((account) => ({
                  value: account.id,
                  label: account.name,
                }))}
              />
              <CategoryPicker
                label="Categoría (opcional)"
                placeholder="Sin categoría"
                hint="Se guarda en el comercio: sus otros movimientos también la toman."
                value={category}
                onChange={setCategory}
              />
            </div>
          </Collapse>

          <div className="pt-3">
            <button
              type="button"
              onClick={() => setMore((is) => !is)}
              aria-expanded={more}
              aria-controls={moreId}
              className="press press-wide flex min-h-11 w-full items-center justify-between gap-3 rounded-lg text-left text-muted text-sm hover:text-text"
            >
              {isTransfer ? "Nota y moneda" : "Banco, nota y moneda"}
              <ChevronDown
                aria-hidden
                className={cn("chevron-turn size-4 shrink-0", more && "rotate-180")}
              />
            </button>
            <Collapse id={moreId} open={more}>
              <div className="flex flex-col gap-5 pt-2 pb-1">
                {isTransfer ? null : (
                  <Field
                    label="Banco (opcional)"
                    maxLength={512}
                    value={bank}
                    onChange={(event) => setBank(event.target.value)}
                  />
                )}
                <TextArea
                  label="Nota (opcional)"
                  maxLength={512}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
                <Select
                  label="Moneda"
                  value={currency}
                  onChange={(event) => setCurrency(event.target.value)}
                  options={catalog.currencies}
                />
              </div>
            </Collapse>
          </div>

          <div className="flex flex-col gap-4 pt-4">
            <Failure error={failure} />

            <div className="flex gap-3">
              <Button
                variant="ghost"
                full
                onClick={() => void navigate({ to: "/transacciones" })}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                full
                busy={saving ? "Guardando…" : false}
                disabled={isTransfer && noAccounts}
              >
                <Check className="size-4" aria-hidden />
                Guardar
              </Button>
            </div>
          </div>
        </form>
      </Card>
    </div>
  );
}
