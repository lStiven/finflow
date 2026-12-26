import { describe, expect, it } from "vitest";
import type { Day } from "@/reports/days";
import { monthKeys, monthsOf, normalMonth } from "@/reports/months";

const at = (local: string) => Date.parse(`${local}:00-05:00`) / 1000;
const spent = (day: string, outgoing: string): Day => ({
  day,
  outgoing,
  incoming: "0",
});
const COP = { currency: "COP" };
const DAYS = [
  spent("2026-10-01", "100"),
  spent("2026-11-01", "200"),
  spent("2026-11-20", "100"),
  spent("2026-12-02", "900"),
];

describe("months of a long period", () => {
  it("names every month, over a change of year", () => {
    expect(
      monthKeys({ from: at("2026-11-01T00:00"), to: at("2027-01-10T09:00") }),
    ).toEqual(["2026-11", "2026-12", "2027-01"]);
  });

  it("averages only the months that are over", () => {
    const months = monthsOf({
      range: { from: at("2026-07-01T00:00"), to: at("2026-12-26T19:00") },
      spent: DAYS,
      lived: DAYS,
      bills: null,
      scope: COP,
      thisMonth: "2026-12",
    });
    const { amount, over } = normalMonth(months);

    // July to September had no data, so they are not months that cost nothing.
    expect(months.map((month) => month.key)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(over.map((month) => month.key)).toEqual(["2026-10", "2026-11"]);
    expect(amount).toBe("200.00");
  });

  it("does not average a month cut by the dates chosen, or joined half way", () => {
    const months = monthsOf({
      range: { from: at("2026-10-15T00:00"), to: at("2026-12-26T19:00") },
      spent: DAYS,
      lived: [spent("2026-10-19", "1")],
      bills: null,
      scope: COP,
      thisMonth: "2026-12",
    });

    expect(months.map((month) => month.closed)).toEqual([false, true, false]);
    expect(normalMonth([]).amount).toBeNull();
  });
});
