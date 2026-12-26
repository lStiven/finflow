import { useQuery } from "@tanstack/react-query";
import { CalendarClock, Check, ChevronDown, Receipt, Wallet } from "lucide-react";
import { type SubmitEvent, useId, useRef, useState } from "react";
import {
  accountsQuery,
  type Bill,
  type BillCadence,
  categoriesQuery,
  merchantsForFilterQuery,
  useAmendBill,
  useDeclareBill,
} from "@/api/queries";
import { CADENCES, cadenceLabel } from "@/bills/schedule";
import { AmountField } from "@/components/ui/AmountField";
import { Button } from "@/components/ui/Button";
import { Collapse } from "@/components/ui/Collapse";
import { Failure } from "@/components/ui/Failure";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Sheet } from "@/components/ui/Sheet";
import { formatAmountInput, parseAmount } from "@/lib/amount";
import { cn } from "@/lib/cn";
import { todayIso } from "@/lib/dates";
import { categoryLabel, UNCATEGORIZED } from "@/merchants/categories";

/** The select hands back a string; this is where it becomes a cadence. */
function toCadence(value: string): BillCadence {
  return CADENCES.includes(value as BillCadence) ? (value as BillCadence) : "monthly";
}

/** What the sheet was opened for: a new bill, or one to correct. */
export type Editing = { bill: Bill | null; id: number };

export function BillSheet({
  open,
  editing,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: Editing;
  onClose: () => void;
  onSaved: (bill: Bill, isNew: boolean) => void;
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={editing.bill ? "Editar factura" : "Nueva factura"}
    >
      {/* Keyed by opening: a second bill must not start with the first one's figures. */}
      <BillForm key={editing.id} bill={editing.bill} onSaved={onSaved} />
    </Sheet>
  );
}

type Wrong = { name?: string; amount?: string; startsOn?: string };

/**
 * Declaring and correcting, in one form: two would be two places for the same
 * fields to disagree. What everybody has to say is in sight; what most bills do
 * without is folded, unless this one already uses it.
 */
function BillForm({
  bill,
  onSaved,
}: {
  bill: Bill | null;
  onSaved: (bill: Bill, isNew: boolean) => void;
}) {
  const { data: accounts } = useQuery(accountsQuery("open"));
  const { data: categories } = useQuery(categoriesQuery);
  const { data: merchants } = useQuery(merchantsForFilterQuery);
  const declare = useDeclareBill();
  const amend = useAmendBill(bill?.id ?? "");
  const saving = bill ? amend : declare;
  const moreId = useId();
  const form = useRef<HTMLFormElement>(null);

  const [name, setName] = useState(bill?.name ?? "");
  const [amount, setAmount] = useState(bill ? formatAmountInput(bill.amount) : "");
  const [cadence, setCadence] = useState<BillCadence>(bill?.cadence ?? "monthly");
  const [startsOn, setStartsOn] = useState(bill?.starts_on ?? todayIso());
  const [accountId, setAccountId] = useState(bill?.account_id ?? "");
  const [category, setCategory] = useState(bill?.category ?? "");
  const [variable, setVariable] = useState(bill?.variable_amount ?? false);
  const [merchantId, setMerchantId] = useState(bill?.merchant_id ?? "");
  const [more, setMore] = useState(
    bill !== null &&
      (bill.account_id !== null || bill.category !== null || bill.variable_amount),
  );
  const [wrong, setWrong] = useState<Wrong>({});

  const open = accounts?.accounts ?? [];
  const known = merchants?.merchants ?? [];

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (saving.isPending) return;

    const parsed = parseAmount(amount);
    const found: Wrong = {
      ...(name.trim() === "" && { name: "Ponle un nombre." }),
      ...(parsed === null && { amount: "Tiene que ser un número mayor que cero." }),
      ...(startsOn === "" && { startsOn: "Elige el día del primer cobro." }),
    };
    setWrong(found);

    if (parsed === null || Object.keys(found).length > 0) {
      // Once the fields are marked: the first one that needs a hand gets it.
      requestAnimationFrame(() =>
        form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
      return;
    }

    const shared = {
      name: name.trim(),
      amount: parsed,
      currency: bill?.currency ?? ("COP" as const),
      cadence,
      starts_on: startsOn,
      variable_amount: variable,
      category: category === "" ? null : category,
      account_id: accountId === "" ? null : accountId,
      merchant_id: merchantId === "" ? null : merchantId,
    };

    if (bill) {
      amend.mutate(
        {
          ...shared,
          direction: bill.direction,
          // Absence means "leave it alone" on a correction, so taking
          // something off has to be said out loud.
          clear_account: accountId === "" && bill.account_id !== null,
          clear_category: category === "" && bill.category !== null,
          clear_merchant: merchantId === "" && bill.merchant_id !== null,
        },
        { onSuccess: (saved) => onSaved(saved, false) },
      );
    } else {
      declare.mutate(
        { ...shared, direction: "outgoing" },
        { onSuccess: (saved) => onSaved(saved, true) },
      );
    }
  }

  return (
    <form ref={form} noValidate onSubmit={submit} className="flex flex-col gap-4 pt-2">
      <Field
        label="Nombre"
        icon={Receipt}
        value={name}
        maxLength={120}
        placeholder="Gimnasio"
        error={wrong.name}
        onChange={(event) => {
          setName(event.target.value);
          setWrong(({ name: _, ...rest }) => rest);
        }}
      />

      <AmountField
        label="Monto"
        icon={Wallet}
        value={amount}
        placeholder="120.000"
        error={wrong.amount}
        onChange={(value) => {
          setAmount(value);
          setWrong(({ amount: _, ...rest }) => rest);
        }}
      />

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
        error={wrong.startsOn}
        onChange={(event) => {
          setStartsOn(event.target.value);
          setWrong(({ startsOn: _, ...rest }) => rest);
        }}
      />

      <Select
        label="¿Quién te cobra?"
        value={merchantId}
        onChange={(event) => setMerchantId(event.target.value)}
        placeholder="Elige el comercio"
        hint="Con el comercio, Finflow reconoce el pago aunque el banco lo escriba distinto."
        options={[
          ...known.map((merchant) => ({
            value: merchant.id,
            label: merchant.display_name,
          })),
          // Kept visible when the list does not reach it — past the first
          // hundred, or merged away since — rather than reading as "none".
          ...(bill?.merchant_id && !known.some((each) => each.id === bill.merchant_id)
            ? [{ value: bill.merchant_id, label: "El comercio que ya tenía" }]
            : []),
        ]}
      />

      <div>
        <button
          type="button"
          onClick={() => setMore((is) => !is)}
          aria-expanded={more}
          aria-controls={moreId}
          className="press press-wide flex min-h-11 w-full items-center justify-between gap-3 rounded-lg text-left text-muted text-sm hover:text-text"
        >
          Cuenta, categoría y monto variable
          <ChevronDown
            aria-hidden
            className={cn("chevron-turn size-4 shrink-0", more && "rotate-180")}
          />
        </button>
        <Collapse id={moreId} open={more}>
          <div className="flex flex-col gap-4 pt-2 pb-1">
            <Select
              label="Sale de"
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
              placeholder="Ninguna cuenta"
              hint="Opcional: si se paga en efectivo, déjala sin cuenta."
              options={[
                ...open.map((account) => ({ value: account.id, label: account.name })),
                // Closed since, or its list still on the way: said, not hidden.
                ...(bill?.account_id &&
                !open.some((account) => account.id === bill.account_id)
                  ? [
                      {
                        value: bill.account_id,
                        label: bill.frozen
                          ? "La cuenta cerrada que tenía"
                          : "La cuenta que ya tenía",
                      },
                    ]
                  : []),
              ]}
            />

            <Select
              label="Categoría"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              placeholder="Sin categoría"
              hint="Es la del gasto cuando se confirme."
              options={(categories?.categories ?? [])
                .filter((option) => option.value !== UNCATEGORIZED)
                .map((option) => ({
                  value: option.value,
                  label: categoryLabel(option.value, option.label),
                }))}
            />

            <label className="flex items-center justify-between gap-3 rounded-xl border border-line bg-ink p-3.5">
              <span className="min-w-0">
                <span className="block font-medium text-sm">
                  El monto cambia cada mes
                </span>
                <span className="block text-faint text-xs">
                  Como la luz: pon un promedio, y el pago de ese comercio se marca solo
                  aunque llegue distinto.
                </span>
              </span>
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-violet"
                checked={variable}
                onChange={(event) => setVariable(event.target.checked)}
              />
            </label>
          </div>
        </Collapse>
      </div>

      <Failure error={saving.error} />

      <Button
        type="submit"
        full
        busy={saving.isPending ? (bill ? "Guardando…" : "Declarando…") : false}
      >
        <Check className="size-4" aria-hidden />
        {bill ? "Guardar" : "Declarar"}
      </Button>
    </form>
  );
}
