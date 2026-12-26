import { describe, expect, it } from "vitest";
import type { Summary } from "@/api/queries";
import {
  type Day,
  daysInMonth,
  daysOf,
  hasMonth,
  isoDaysBetween,
  isWholeMonth,
  linesOf,
  runningTotal,
} from "@/reports/days";

const spent = (day: string, outgoing: string): Day => ({
  day,
  outgoing,
  incoming: "0",
});

describe("daysOf", () => {
  it("reads one currency, in order, whatever order it arrives in", () => {
    const totals = (currency: string, outgoing: string) => ({
      currency,
      outgoing,
      incoming: "0",
      net: `-${outgoing}`,
      movements: 1,
    });
    const summary = {
      groups: [
        { key: "2026-12-03", label: "", movements: 1, totals: [totals("COP", "5")] },
        {
          key: "2026-12-01",
          label: "",
          movements: 2,
          totals: [totals("USD", "9"), totals("COP", "7")],
        },
        { key: "2026-12-02", label: "", movements: 1, totals: [totals("USD", "1")] },
      ],
    } as unknown as Summary;

    // Two currencies are never added, nor is one drawn as the other.
    expect(daysOf(summary, "COP").map((day) => [day.day, day.outgoing])).toEqual([
      ["2026-12-01", "7"],
      ["2026-12-03", "5"],
    ]);
  });
});

describe("runningTotal", () => {
  it("fills the days nothing moved, exactly", () => {
    const days = [spent("2026-12-01", "0.10"), spent("2026-12-03", "0.20")];

    expect(runningTotal(days, "2026-12-01", 4)).toEqual(["0.1", "0.1", "0.3", "0.3"]);
  });

  it("counts from the day it is told, over a change of year", () => {
    const days = [spent("2026-12-30", "9"), spent("2027-01-01", "1")];

    expect(runningTotal(days, "2026-12-31", 2)).toEqual(["0", "1"]);
  });
});

describe("linesOf", () => {
  const days = [
    spent("2026-02-10", "100"),
    spent("2026-02-28", "50"),
    spent("2026-03-01", "30"),
    spent("2026-03-31", "10"),
  ];

  it("holds a shorter month at its last figure: 31 March against February", () => {
    const lines = linesOf({
      days,
      from: "2026-03-01",
      lived: 31,
      length: daysInMonth("2026-03"),
      earlier: [{ from: "2026-02-01", length: daysInMonth("2026-02") }],
      beforeNow: "150",
    });

    expect(lines.current).toHaveLength(31);
    expect(lines.current.at(-1)).toBe("40");
    expect(lines.before?.[27]).toBe("150.00");
    expect(lines.before?.[30]).toBe("150");
  });

  it("stops the current line today, and goes on with the earlier one", () => {
    const lines = linesOf({
      days,
      from: "2026-03-01",
      lived: 10,
      length: 31,
      earlier: [{ from: "2026-02-01", length: 28 }],
      beforeNow: "40",
    });

    expect(lines.current).toHaveLength(10);
    expect(lines.before).toHaveLength(31);
    // Today says what the sentence above compares with, not the whole day's.
    expect(lines.before?.[9]).toBe("40");
    expect(lines.before?.[10]).toBe("100.00");
  });

  it("averages several months day by day", () => {
    const lines = linesOf({
      days,
      from: "2026-04-01",
      lived: 30,
      length: 30,
      earlier: [
        { from: "2026-02-01", length: 28 },
        { from: "2026-03-01", length: 31 },
      ],
      beforeNow: null,
    });

    expect(lines.before?.at(0)).toBe("15.00");
    expect(lines.before?.at(-1)).toBe("90.00");
  });

  it("has no earlier line with nothing to compare", () => {
    const lines = linesOf({
      days,
      from: "2026-03-01",
      lived: 3,
      length: 31,
      earlier: [],
      beforeNow: null,
    });

    expect(lines.before).toBeNull();
  });
});

describe("since when there is data", () => {
  it("does not call a month whole when somebody arrived half way", () => {
    const days = [spent("2026-11-19", "10")];

    expect(hasMonth(days, "2026-10")).toBe(false);
    expect(hasMonth(days, "2026-11")).toBe(true);
    expect(isWholeMonth(days, "2026-11")).toBe(false);
    expect(isWholeMonth(days, "2026-12")).toBe(true);
    expect(isWholeMonth([], "2026-12")).toBe(false);
  });
});

describe("isoDaysBetween", () => {
  it("counts both ends, over a month's end and a year's", () => {
    expect(isoDaysBetween("2026-12-01", "2026-12-01")).toBe(1);
    expect(isoDaysBetween("2026-02-27", "2026-03-01")).toBe(3);
    expect(isoDaysBetween("2026-12-30", "2027-01-02")).toBe(4);
    expect(isoDaysBetween("2026-12-02", "2026-12-01")).toBe(0);
  });
});
