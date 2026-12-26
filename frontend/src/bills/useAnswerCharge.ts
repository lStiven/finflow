import { type BillOccurrence, type ChargeAction, useSettleCharge } from "@/api/queries";
import { keyOf } from "@/bills/month";

/**
 * Answering for one charge, from the row or from the tray.
 *
 * `onAct` is told which charge as it is pressed: by the time the answer comes
 * back the row that asked is gone, and the screen has to know which one to
 * follow to its new place.
 */
export function useAnswerCharge(
  occurrence: BillOccurrence,
  onAct: (key: string) => void,
) {
  const settle = useSettleCharge();

  return {
    doing: settle.isPending ? settle.variables.action : null,
    error: settle.error,
    run: (action: ChargeAction, amount?: string) => {
      if (settle.isPending) return;
      onAct(keyOf(occurrence));
      settle.mutate({
        billId: occurrence.bill_id,
        period: occurrence.due_on,
        action,
        amount,
        // The charge's own currency, never a constant: the server refuses an
        // amount in a currency the bill is not in rather than converting it.
        currency: occurrence.currency,
      });
    },
  };
}
