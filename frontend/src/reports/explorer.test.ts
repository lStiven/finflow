import { describe, expect, it } from "vitest";
import {
  calendarCells,
  dayColumns,
  REST,
  restingColumn,
  ringSlices,
  weekdayColumns,
} from "@/reports/explorer";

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

describe("calendarCells", () => {
  const month = { from: "2026-12-01", count: 31, today: "2026-12-26" };

  it("starts on the weekday the month does, Monday first", () => {
    // The 1st of December 2026 is a Tuesday.
    expect(calendarCells([], month).lead).toBe(1);
    expect(calendarCells([], { ...month, from: "2026-11-01" }).lead).toBe(6);
  });

  it("has every day of the month and says which are still to come", () => {
    const { cells } = calendarCells([], month);
    expect(cells).toHaveLength(31);
    expect(cells.filter((cell) => cell.ahead).map((cell) => cell.number)).toEqual([
      "27",
      "28",
      "29",
      "30",
      "31",
    ]);
  });

  it("spreads the heat over the days, however dear one of them is", () => {
    const { cells } = calendarCells(
      [
        spent("2026-12-01", "1450000"),
        spent("2026-12-02", "10000"),
        spent("2026-12-03", "20000"),
        spent("2026-12-04", "30000"),
      ],
      month,
    );
    expect(cells.slice(0, 5).map((cell) => cell.heat)).toEqual([4, 1, 2, 3, 0]);
  });

  it("gives equal days the same heat", () => {
    const { cells } = calendarCells(
      [spent("2026-12-01", "50"), spent("2026-12-02", "50")],
      month,
    );
    expect(cells[0]?.heat).toBe(cells[1]?.heat);
  });

  it("names the month where another one begins", () => {
    const { cells } = calendarCells([], { ...month, from: "2026-12-30", count: 4 });
    expect(cells.map((cell) => cell.number)).toEqual(["30", "31", "1 ene", "2"]);
  });
});

describe("ringSlices", () => {
  const row = (key: string, amount: string) => ({ key, label: key, amount, tone: key });

  it("folds what the list does not show, to the cent", () => {
    const slices = ringSlices(
      [row("a", "10"), row("b", "5"), row("c", "0.10"), row("d", "0.20")],
      2,
    );
    expect(slices.map(({ key, amount }) => [key, amount])).toEqual([
      ["a", "10"],
      ["b", "5"],
      [REST, "0.3"],
    ]);
    expect(slices.at(-1)?.label).toBe("Las otras 2");
  });

  it("draws nothing for a single row", () => {
    expect(ringSlices([row("a", "10")], 6)).toEqual([]);
  });
});
