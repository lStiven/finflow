import type { Transaction } from "@/api/queries";
import { transferTitle } from "@/lib/transfers";

type Named = Pick<Transaction, "transfer" | "merchant" | "counterparty">;

/** What a movement is called wherever it is listed or opened. */
export function movementName({ transfer, merchant, counterparty }: Named): string {
  return transfer
    ? transferTitle(transfer, counterparty)
    : (merchant?.display_name ?? counterparty);
}

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/**
 * The «Contraparte» row, or null when it would only repeat something.
 *
 * On a pair it is machine text (`credit_card *1234`) that feeds the movement's
 * identity. On a lone leg it is what its owner typed, and the only thing
 * naming the other side. On anything else it is what the bank wrote, worth a
 * row only where the merchant's name does not already say it.
 */
export function counterpartyRow({
  transfer,
  merchant,
  counterparty,
}: Named): { label: string; text: string } | null {
  if (transfer) {
    return transfer.external ? { label: "Otro lado", text: counterparty } : null;
  }
  if (merchant && plain(merchant.display_name) === plain(counterparty)) return null;

  return { label: "Contraparte", text: counterparty };
}
