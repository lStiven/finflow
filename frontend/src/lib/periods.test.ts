import { describe, expect, it, vi } from "vitest";
import {
  describeRange,
  describeWhen,
  intervalFor,
  type Range,
  resolveRange,
  runningMonth,
  sameDaysBefore,
} from "@/lib/periods";

/** 2026-09-02 12:00 in Bogotá. */
const NOW_MS = 1_788_368_400_000;
const AUGUST_START = 1_785_560_400;
const SEPTEMBER_START = 1_788_238_800;
const JULY_START = 1_782_882_000;
const DAY = 86_400;
const HOUR = 3_600;

function at<T>(millis: number, run: () => T): T {
  vi.useFakeTimers();
  vi.setSystemTime(millis);
  try {
    return run();
  } finally {
    vi.useRealTimers();
  }
}

describe("resolveRange", () => {
  it("ends the running month at now, not at the end of the month", () => {
    /*
     * A window covering the whole of September would be compared against the
     * whole of August, and on the 2nd that reports spending down by 90-odd
     * percent every single time.
     */
    const range = at(NOW_MS, () => resolveRange("mes"));

    expect(range?.from).toBe(SEPTEMBER_START);
    // The end of the running hour: stable for a query key, never past it.
    expect(range?.to).toBe(NOW_MS / 1000 + HOUR);
    expect(range?.to).toBeLessThan(SEPTEMBER_START + 31 * DAY);
  });

  it("counts what was written earlier in the hour that is running", () => {
    /*
     * The end is exclusive. Rounded down to the hour, a purchase at 12:00 was
     * outside «Este mes» until 13:00 — which is how a run at 12:57 found the
     * month empty.
     */
    const writtenAt = NOW_MS / 1000;
    const range = at(NOW_MS + 57 * 60 * 1000, () => resolveRange("mes"));

    expect(range?.to).toBeGreaterThan(writtenAt);
  });

  it("gives the finished month whole ends, both of them real month bounds", () => {
    const range = at(NOW_MS, () => resolveRange("mes-pasado"));

    expect(range).toEqual({ from: AUGUST_START, to: SEPTEMBER_START });
  });

  it("counts a multi-month preset back to the start of a month", () => {
    const range = at(NOW_MS, () => resolveRange("3-meses"));

    // July, August, September — three months, opening on the 1st of July.
    expect(range?.from).toBe(JULY_START);
  });

  it("starts the year preset at the first of January", () => {
    const range = at(NOW_MS, () => resolveRange("ano"));

    expect(range?.from).toBe(1_767_243_600); // 2026-01-01 00:00 Bogotá
  });

  it("includes the last day a custom range names", () => {
    // "Hasta el 15" has to cover the 15th, so the exclusive bound is the 16th.
    const range = resolveRange("custom", { from: "2026-08-01", to: "2026-08-15" });

    expect(range?.from).toBe(AUGUST_START);
    expect(range?.to).toBe(AUGUST_START + 15 * DAY);
  });

  it("refuses a custom range that is missing a side or runs backwards", () => {
    expect(resolveRange("custom", { from: "2026-08-01" })).toBeNull();
    expect(resolveRange("custom", {})).toBeNull();
    expect(resolveRange("custom", { from: "2026-08-15", to: "2026-08-01" })).toBeNull();
  });
});

describe("intervalFor", () => {
  it("steps by day over a month, by week over a quarter, by month over a year", () => {
    expect(intervalFor({ from: 0, to: 20 * DAY })).toBe("day");
    expect(intervalFor({ from: 0, to: 90 * DAY })).toBe("week");
    expect(intervalFor({ from: 0, to: 365 * DAY })).toBe("month");
  });
});

/** Epoch seconds of a Bogotá wall clock, `2026-03-31T15:30`. */
function bogota(local: string): number {
  return Date.parse(`${local}:00-05:00`) / 1000;
}

function days(from: string, to: string): Range {
  return { from: bogota(`${from}T00:00`), to: bogota(`${to}T00:00`) };
}

function atLocal<T>(local: string, run: () => T): T {
  return at(bogota(local) * 1000, run);
}

describe("sameDaysBefore", () => {
  it("compares a running month with the same days, not with the same length", () => {
    /*
     * On the 26th of December the window of equal length immediately before is
     * the 5th to the 30th of November: no 1st, so no rent, and spending reads
     * 136% up in a month that is 26% up.
     */
    const { range, previous } = atLocal("2026-12-26T18:20", runningMonth);

    expect(range).toEqual({
      from: bogota("2026-12-01T00:00"),
      to: bogota("2026-12-26T19:00"),
    });
    expect(previous).toEqual({
      from: bogota("2026-11-01T00:00"),
      to: bogota("2026-11-26T19:00"),
    });
  });

  it("stops at the end of a shorter month instead of running into the next", () => {
    const { previous } = atLocal("2026-03-31T15:30", runningMonth);

    expect(previous).toEqual(days("2026-02-01", "2026-03-01"));
  });

  it("finds the 29th of a leap February", () => {
    const { previous } = atLocal("2028-03-29T10:30", runningMonth);

    expect(previous.to).toBe(bogota("2028-02-29T11:00"));
  });

  it("crosses the year: January is measured against December", () => {
    const { previousMonth, previous } = atLocal("2027-01-10T09:30", runningMonth);

    expect(previousMonth).toBe("2026-12");
    expect(previous).toEqual({
      from: bogota("2026-12-01T00:00"),
      to: bogota("2026-12-10T10:00"),
    });
  });

  it("compares the last hour of a month with the whole of the one before", () => {
    const { previous } = atLocal("2026-04-30T23:30", runningMonth);

    expect(previous).toEqual(days("2026-03-01", "2026-04-01"));
  });

  it("puts a finished month against a finished month, whatever their lengths", () => {
    expect(
      sameDaysBefore(days("2026-03-01", "2026-04-01"), {
        now: bogota("2026-04-15T00:00"),
      }),
    ).toEqual(days("2026-02-01", "2026-03-01"));
  });

  it("moves several running months back by as many months", () => {
    const previous = atLocal("2026-12-26T18:20", () => {
      const range = resolveRange("3-meses");
      if (!range) throw new Error("no range");
      return sameDaysBefore(range);
    });

    expect(previous).toEqual({
      from: bogota("2026-07-01T00:00"),
      to: bogota("2026-09-26T19:00"),
    });
  });

  it("goes further back from the range itself, past a month that was shorter", () => {
    const january = atLocal("2026-03-31T15:30", () => {
      const range = resolveRange("mes");
      if (!range) throw new Error("no range");
      return sameDaysBefore(range, { times: 2 });
    });

    expect(january).toEqual({
      from: bogota("2026-01-01T00:00"),
      to: bogota("2026-01-31T16:00"),
    });
  });

  it("compares this year with the same days of the last one", () => {
    const previous = atLocal("2026-03-10T08:15", () => {
      const range = resolveRange("ano");
      if (!range) throw new Error("no range");
      return sameDaysBefore(range, { yearly: true });
    });

    expect(previous).toEqual({
      from: bogota("2025-01-01T00:00"),
      to: bogota("2025-03-10T09:00"),
    });
  });

  it("gives a custom range that opens mid-month the same days just before", () => {
    expect(
      sameDaysBefore(days("2026-08-10", "2026-08-21"), {
        now: bogota("2026-12-01T00:00"),
      }),
    ).toEqual(days("2026-07-30", "2026-08-10"));
  });

  it("does not count days still to come in a range that reaches past today", () => {
    expect(
      sameDaysBefore(days("2026-12-01", "2027-01-01"), {
        now: bogota("2026-12-26T19:00"),
      }),
    ).toEqual({
      from: bogota("2026-11-01T00:00"),
      to: bogota("2026-11-26T19:00"),
    });
  });
});

describe("describeRange", () => {
  const read = (range: Range) =>
    atLocal("2026-12-26T18:20", () => describeRange(range));

  it("names a whole month, and the days of part of one", () => {
    expect(read(days("2026-11-01", "2026-12-01"))).toBe("noviembre");
    expect(read(days("2026-11-01", "2026-11-27"))).toBe("1 al 26 de nov");
    expect(read(days("2026-11-09", "2026-11-10"))).toBe("9 de nov");
  });

  it("says the year only when it is not this one", () => {
    expect(read(days("2025-12-01", "2026-01-01"))).toBe("diciembre de 2025");
    expect(read(days("2026-07-01", "2026-09-27"))).toBe("1 de jul al 26 de sept");
    expect(read(days("2025-12-20", "2026-01-05"))).toBe(
      "20 de dic de 2025 al 4 de ene",
    );
  });

  it("reads after «más que»", () => {
    const when = (range: Range) =>
      atLocal("2026-12-26T18:20", () => describeWhen(range));

    expect(when(days("2026-11-01", "2026-12-01"))).toBe("en noviembre");
    expect(when(days("2026-11-01", "2026-11-27"))).toBe("del 1 al 26 de nov");
    expect(when(days("2026-11-09", "2026-11-10"))).toBe("el 9 de nov");
  });
});
