import { parseAmount } from "@/lib/amount";

/** How many categories one budget may gather. The API refuses more. */
const MAX_SCOPE_CATEGORIES = 20;

export type BudgetWrong = {
  name?: string;
  limit?: string;
  categories?: string;
  warnAt?: string;
};

/** What is wrong with a cap as it was typed, each thing under its own field. */
export function budgetWrong(draft: {
  name: string;
  limit: string;
  categories: readonly string[];
  warnAt: string;
}): BudgetWrong {
  const percent = /^\d{1,2}$/.test(draft.warnAt.trim()) ? Number(draft.warnAt) : 0;

  return {
    ...(draft.name.trim() === "" && { name: "Ponle un nombre." }),
    ...(parseAmount(draft.limit) === null && {
      limit: "Tiene que ser un número mayor que cero.",
    }),
    ...(draft.categories.length > MAX_SCOPE_CATEGORIES && {
      categories: `Un tope cubre hasta ${MAX_SCOPE_CATEGORIES} categorías. Déjalo sin ninguna para cubrir todo el mes.`,
    }),
    ...(percent < 1 && { warnAt: "Va entre 1 y 99 por ciento del tope." }),
  };
}
