import { describe, expect, it } from "vitest";
import { budgetWrong } from "@/budgets/draft";

const draft = { name: "Salidas", limit: "600.000", categories: [], warnAt: "80" };

describe("un tope antes de enviarlo", () => {
  it("sin categorías está bien: vigila todo el mes", () => {
    expect(budgetWrong(draft)).toEqual({});
  });

  it("cada cosa que falta se dice en su campo", () => {
    expect(
      Object.keys(budgetWrong({ ...draft, name: "  ", limit: "0", warnAt: "" })),
    ).toEqual(["name", "limit", "warnAt"]);
  });

  it("el aviso va de 1 a 99, en enteros", () => {
    for (const warnAt of ["1", "99", " 80 "]) {
      expect(budgetWrong({ ...draft, warnAt }).warnAt).toBeUndefined();
    }
    for (const warnAt of ["0", "100", "7.5", "ocho", "-5"]) {
      expect(budgetWrong({ ...draft, warnAt }).warnAt).toBeDefined();
    }
  });

  it("veinte categorías caben, veintiuna no", () => {
    const many = (count: number) => Array.from({ length: count }, (_, i) => `c${i}`);
    expect(budgetWrong({ ...draft, categories: many(20) }).categories).toBeUndefined();
    expect(budgetWrong({ ...draft, categories: many(21) }).categories).toBeDefined();
  });
});
