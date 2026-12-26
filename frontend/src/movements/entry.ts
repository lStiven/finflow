import { parseAmount } from "@/lib/amount";
import { fromLocalInput } from "@/lib/dates";
import { OUTSIDE } from "@/transfers/sides";

/**
 * What the form is recording. The first two are one movement of money in or
 * out; the third is money its owner moved between their own balances — the
 * card paid from savings, savings topped up from Nequi. It goes to a different
 * endpoint and is neither spending nor income, which is the whole reason it
 * is not just a direction.
 */
export type EntryKind = "outgoing" | "incoming" | "transfer";

export type EntryFields = {
  kind: EntryKind;
  amount: string;
  counterparty: string;
  occurredAt: string;
  /** Each an account id, `OUTSIDE`, or empty until chosen. */
  from: string;
  to: string;
};

export type EntryWrong = Partial<
  Record<"amount" | "counterparty" | "occurredAt" | "from" | "to", string>
>;

/**
 * What is wrong with a movement typed by hand, field by field.
 *
 * Only the fields its kind shows: a description left empty is nothing to
 * complain about on a transfer, where nobody can see it.
 */
export function entryProblems(fields: EntryFields): EntryWrong {
  const wrong: EntryWrong = {};

  if (parseAmount(fields.amount) === null) {
    wrong.amount = "Tiene que ser un número mayor que cero.";
  }
  if (fromLocalInput(fields.occurredAt) === null) {
    wrong.occurredAt = "Elige el día y la hora.";
  }

  if (fields.kind !== "transfer") {
    if (fields.counterparty.trim() === "") {
      wrong.counterparty = "Escribe quién cobró o pagó.";
    }
    return wrong;
  }

  if (fields.from === "") wrong.from = "Elige de dónde salió.";
  if (fields.to === "") wrong.to = "Elige a dónde llegó.";
  else if (fields.from === fields.to) {
    wrong.to =
      fields.to === OUTSIDE
        ? "Al menos un lado tiene que ser una cuenta tuya: si no, no se mueve ningún saldo."
        : "Elige una cuenta distinta de la de origen.";
  }

  return wrong;
}
