import { describe, expect, it } from "vitest";
import type { BudgetProgress, RecurringSeries, SummaryGroup } from "@/api/queries";
import type { Shift } from "@/reports/changes";
import { nextStep, unplaced } from "@/reports/nextStep";

const shift = (key: string | null, current = "100") => ({ key, current }) as Shift;
const series = (over: Partial<RecurringSeries>) =>
  ({
    name: "Gimnasio",
    category: "health",
    currency: "COP",
    direction: "outgoing",
    confidence: "0.9",
    bill_id: null,
    ...over,
  }) as RecurringSeries;
const budget = (categories: string[], over: Partial<BudgetProgress> = {}) =>
  ({
    name: "Comer fuera",
    currency: "COP",
    retired: false,
    scope: { categories },
    ...over,
  }) as BudgetProgress;
const step = (
  of: Shift,
  found: RecurringSeries[] = [],
  budgets: BudgetProgress[] = [],
) => nextStep({ shift: of, series: found, budgets, currency: "COP" });

describe("nextStep", () => {
  it("asks for a name before anything else", () => {
    expect(step(shift(null))).toEqual({ kind: "classify" });
    expect(step(shift("uncategorized"))).toEqual({ kind: "classify" });
  });

  it("offers to declare what comes every month and is not declared", () => {
    expect(step(shift("health"), [series({})])).toEqual({
      kind: "declare",
      name: "Gimnasio",
    });
    for (const other of [
      { bill_id: "ya" },
      { direction: "incoming" as const },
      { category: "shopping" },
      { currency: "USD" as const },
      { confidence: "0.7" },
    ]) {
      expect(step(shift("health"), [series(other)]).kind).toBe("cap");
    }
  });

  it("does not call a bill what is bought, however regular", () => {
    const zara = series({ name: "Zara", category: "shopping" });
    expect(step(shift("shopping"), [zara]).kind).toBe("cap");
  });

  it("offers a cap with its category, or the one there already is", () => {
    expect(step(shift("restaurants"))).toEqual({
      kind: "cap",
      preset: { category: "restaurants", currency: "COP", spent: "100" },
    });
    expect(step(shift("restaurants"), [], [budget(["restaurants"])])).toEqual({
      kind: "capped",
      name: "Comer fuera",
    });
    expect(
      step(shift("restaurants"), [], [budget(["restaurants"], { retired: true })]).kind,
    ).toBe("cap");
  });

  it("reads a merchant through the category the screen is filtered by", () => {
    const gym = { shift: shift("m-1"), category: "health", currency: "COP" };

    expect(
      nextStep({ ...gym, series: [series({ merchant_id: "m-1" })], budgets: [] }).kind,
    ).toBe("declare");
    expect(
      nextStep({ ...gym, series: [series({ merchant_id: "m-2" })], budgets: [] }),
    ).toMatchObject({ kind: "cap", preset: { category: "health" } });
  });

  it("offers nothing for what stopped", () => {
    expect(step(shift("health", "0"), [series({})])).toEqual({ kind: "none" });
  });
});

describe("unplaced", () => {
  const group = (key: string | null, outgoing: string) =>
    ({ key, totals: [{ currency: "COP", outgoing }] }) as SummaryGroup;

  it("speaks up only when it is more than a twentieth of the spending", () => {
    const groups = [
      group(null, "40"),
      group("uncategorized", "20"),
      group("fuel", "9"),
    ];

    expect(unplaced(groups, "COP", "1000")).toBe("60");
    expect(unplaced(groups, "COP", "1200")).toBeNull();
    expect(unplaced([group("fuel", "9")], "COP", "9")).toBeNull();
  });
});
