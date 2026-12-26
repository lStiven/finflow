import { describe, expect, it } from "vitest";
import { dayColumns, restingColumn, weekdayColumns } from "@/reports/explorer";

const spent = (day: string, outgoing: string) => ({ day, outgoing, incoming: "0" });

describe("dayColumns", () => {
  it("has every day, the ones with nothing too, and labels a few", () => {
    const columns = dayColumns(
      [spent("2026-12-01", "100"), spent("2026-12-12", "40")],
      "2026-12-01",
      12,
    );

    expect(columns).toHaveLength(12);
    expect(columns.map((column) => column.label).join("|")).toBe("1|||||6|||||11|");
    expect([columns[0]?.amount, columns[1]?.amount, columns[11]?.amount]).toEqual([
      "100",
      "0",
      "40",
    ]);
    expect(columns[11]?.full).toBe("12 de dic");
  });

  it("crosses into the next month by date and not by number", () => {
    const keys = dayColumns([], "2026-02-27", 3).map((column) => column.key);
    expect(keys).toEqual(["2026-02-27", "2026-02-28", "2026-03-01"]);
  });
});

describe("weekdayColumns", () => {
  it("fills in the days nothing happened on, Monday first", () => {
    // The 1st, 8th and 6th of December 2026: two Tuesdays and a Sunday.
    const columns = weekdayColumns([
      spent("2026-12-01", "100"),
      spent("2026-12-08", "50"),
      spent("2026-12-06", "7"),
    ]);

    expect(columns.map((column) => column.label)).toEqual([
      "Lun",
      "Mar",
      "Mié",
      "Jue",
      "Vie",
      "Sáb",
      "Dom",
    ]);
    expect(columns.map((column) => Number(column.amount))).toEqual([
      0, 150, 0, 0, 0, 0, 7,
    ]);
  });
});

describe("restingColumn", () => {
  const columns = dayColumns(
    [spent("2026-12-02", "9"), spent("2026-12-03", "10")],
    "2026-12-01",
    3,
  );

  it("reads the largest until a day is picked", () => {
    expect(restingColumn(columns)).toBe(2);
    expect(restingColumn(columns, "2026-12-02")).toBe(1);
    expect(restingColumn(columns, "2026-11-02")).toBe(2);
    expect(restingColumn([])).toBe(0);
  });
});
