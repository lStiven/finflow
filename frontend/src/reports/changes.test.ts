import { describe, expect, it } from "vitest";
import type { SummaryGroup } from "@/api/queries";
import { heaviestWindow, whatChanged } from "@/reports/changes";

const group = (key: string | null, outgoing: string, movements: number) =>
  ({
    key,
    label: key ?? "Unattributed",
    movements,
    totals: [{ currency: "COP", outgoing, incoming: "0", net: "0", movements }],
  }) as SummaryGroup;

const between = (current: SummaryGroup[], earlier: SummaryGroup[], stretches = 1) =>
  whatChanged({ current, earlier, stretches, currency: "COP" });

describe("whatChanged", () => {
  it("orders by money and says how much is about how often", () => {
    const shifts = between(
      [group("restaurants", "400000", 8), group("groceries", "700000", 5)],
      [group("restaurants", "250000", 5), group("groceries", "900000", 6)],
    );

    expect(shifts.map((shift) => [shift.key, shift.sign, shift.amount])).toEqual([
      ["groceries", -1, "200000"],
      ["restaurants", 1, "150000"],
    ]);
    expect(shifts.map((shift) => shift.reason)).toEqual([
      "por 1 compra menos",
      "por 3 compras más",
    ]);
  });

  it("does not claim the count explains what it does not", () => {
    // One more purchase at the usual size is $ 50.000 of the $ 300.000.
    expect(
      between([group("shopping", "400000", 3)], [group("shopping", "100000", 2)])[0]
        ?.reason,
    ).toBe("en 3 compras, antes 2");
    expect(
      between([group("shopping", "400000", 2)], [group("shopping", "100000", 2)])[0]
        ?.reason,
    ).toBe("en las mismas 2 compras");
    expect(
      between([group("shopping", "400000", 1)], [group("shopping", "100000", 1)])[0]
        ?.reason,
    ).toBe("en una sola compra");
  });

  it("speaks of payments where nothing is bought", () => {
    expect(
      between([group("utilities", "300000", 3)], [group("utilities", "100000", 1)])[0]
        ?.reason,
    ).toBe("por 2 pagos más");
  });

  it("sees what is new and what stopped", () => {
    const shifts = between(
      [group("travel", "500000", 1)],
      [group("health", "90000", 2)],
    );

    expect(shifts.map((shift) => [shift.key, shift.previous, shift.reason])).toEqual([
      ["travel", "0.00", "en una sola compra"],
      ["health", "90000.00", "porque esta vez no hubo"],
    ]);
  });

  it("stays quiet about small change", () => {
    expect(
      between([group("groceries", "519000", 4)], [group("groceries", "500000", 4)]),
    ).toEqual([]);
    // Two per cent of three millions is the bar there, not $ 20.000.
    expect(
      between(
        [group("other", "3000000", 1), group("fuel", "50000", 1)],
        [group("other", "3000000", 1)],
      ),
    ).toEqual([]);
  });

  it("averages several earlier stretches, a month without it included", () => {
    const [shift] = between(
      [group("restaurants", "400000", 8)],
      // Two months had it and the third did not: 600.000 over three.
      [group("restaurants", "300000", 5), group("restaurants", "300000", 7)],
      3,
    );

    expect(shift?.previous).toBe("200000.00");
    expect(shift?.reason).toBe("por 4 compras más");
  });

  it("gives five at most, and none with nothing to compare", () => {
    const many = ["a", "b", "c", "d", "e", "f", "g"].map((key, index) =>
      group(key, String(100000 * (index + 1)), 1),
    );

    expect(between(many, [])).toHaveLength(5);
    expect(between(many, [])[0]?.key).toBe("g");
    expect(between(many, [], 0)).toEqual([]);
  });
});

describe("heaviestWindow", () => {
  it("shows the month that had it, not the last one", () => {
    const months = [[], [group("travel", "100", 1)], [group("travel", "900000", 1)]];
    expect(heaviestWindow(months, "travel", "COP")).toBe(2);
  });

  it("stays on the nearest when none is larger", () => {
    const months = [[group(null, "5", 1)], [group(null, "5", 1)]];
    expect(heaviestWindow(months, null, "COP")).toBe(0);
    expect(heaviestWindow([], "travel", "COP")).toBe(0);
  });
});
