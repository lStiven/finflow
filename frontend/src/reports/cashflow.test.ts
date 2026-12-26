import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Summary } from "@/api/queries";
import { monthKeyOf, monthRange } from "@/lib/dates";
import { cashMonths, cashWindow } from "@/reports/cashflow";

const month = (key: string) => monthRange(key) ?? { from: 0, to: 0 };
const keysOf = ({ from, to }: { from: number; to: number }) => [
  monthKeyOf(from),
  monthKeyOf(to - 1),
];

const summary = (rows: [string, string, string, string?][]) =>
  ({
    groups: rows.map(([key, incoming, outgoing, currency = "COP"]) => ({
      key,
      label: key,
      totals: [{ currency, incoming, outgoing, movements: 1 }],
    })),
  }) as unknown as Summary;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-15T12:00:00-05:00"));
});
afterEach(() => vi.useRealTimers());

describe("cashWindow", () => {
  it("draws six months of a single one, across the year", () => {
    expect(keysOf(cashWindow(month("2027-01")))).toEqual(["2026-08", "2027-01"]);
  });

  it("covers a longer period whole, and never more than a year", () => {
    expect(
      keysOf(cashWindow({ from: month("2026-03").from, to: month("2026-12").to })),
    ).toEqual(["2026-03", "2026-12"]);
    expect(
      keysOf(cashWindow({ from: month("2024-01").from, to: month("2026-12").to })),
    ).toEqual(["2026-01", "2026-12"]);
  });

  it("ends now in the month being lived, and at its end in a closed one", () => {
    expect(cashWindow(month("2027-01")).to).toBeLessThan(month("2027-01").to);
    expect(cashWindow(month("2026-12")).to).toBe(month("2026-12").to);
  });
});

describe("cashMonths", () => {
  const window = { from: month("2026-09").from, to: month("2026-12").to };

  it("says what was left, to the cent, and below zero when it was short", () => {
    expect(
      cashMonths(
        summary([
          ["2026-12", "2600000.10", "3740200.20"],
          ["2026-11", "100.30", "100.10"],
        ]),
        { window, currency: "COP" },
      ).map(({ key, left }) => [key, left]),
    ).toEqual([
      ["2026-11", "0.2"],
      ["2026-12", "-1140200.1"],
    ]);
  });

  it("keeps an empty month in the middle and none before the first", () => {
    expect(
      cashMonths(
        summary([
          ["2026-12", "1", "1"],
          ["2026-10", "1", "1"],
        ]),
        { window, currency: "COP" },
      ).map(({ key }) => key),
    ).toEqual(["2026-10", "2026-11", "2026-12"]);
  });

  it("never mixes in another currency", () => {
    expect(
      cashMonths(summary([["2026-12", "5", "5", "USD"]]), { window, currency: "COP" }),
    ).toEqual([]);
  });
});
