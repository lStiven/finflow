import { useQuery } from "@tanstack/react-query";
import {
  accountsQuery,
  type Bill,
  categoriesQuery,
  merchantsForFilterQuery,
} from "@/api/queries";
import { categoryLabel } from "@/merchants/categories";

/**
 * The names behind a bill's ids.
 *
 * None of these lists holds the screen up: while one is on its way, or if it
 * fails, the detail it would name is left out and the bills are still there.
 */
export function useBillNames() {
  const { data: accounts } = useQuery(accountsQuery("open"));
  const { data: categories } = useQuery(categoriesQuery);
  const { data: merchants } = useQuery(merchantsForFilterQuery);

  return {
    account(bill: Bill): string | null {
      if (bill.frozen) return "Una cuenta cerrada";
      if (bill.account_id === null) return "Ninguna cuenta";

      return (
        accounts?.accounts.find((each) => each.id === bill.account_id)?.name ?? null
      );
    },
    category(bill: Bill): string | null {
      if (bill.category === null) return "Sin categoría";
      const found = categories?.categories.find((each) => each.value === bill.category);

      return found ? categoryLabel(found.value, found.label) : null;
    },
    merchant(bill: Bill): string | null {
      if (bill.merchant_id === null) return null;

      return (
        merchants?.merchants.find((each) => each.id === bill.merchant_id)
          ?.display_name ?? null
      );
    },
  };
}

export type BillNames = ReturnType<typeof useBillNames>;
