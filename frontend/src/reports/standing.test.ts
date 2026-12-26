import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Allowance, BillsView, Summary } from "@/api/queries";
import { monthRange } from "@/lib/dates";
import {
  allowanceFor,
  closedComparison,
  coverageOf,
  monthsStanding,
  runStanding,
  usableBills,
} from "@/reports/standing";
import { type ReportSearch, resolveView } from "@/reports/view";

const HOLDINGS = {
  net_worth: [{ currency: "COP" }],
  accounts: [{ id: "ahorros" }],
};
const viewOf = (search: ReportSearch = {}) => resolveView(search, HOLDINGS);

/** What was spent each day, as the API answers it: newest first, gaps left out. */
const byDay = (spent: Record<string, string>) =>
  ({
    groups: Object.entries(spent)
      .sort(([left], [right]) => right.localeCompare(left))
      .map(([key, outgoing]) => ({
        key,
        label: key,
        movements: 1,
        totals: [{ currency: "COP", outgoing, incoming: "10", net: "0", movements: 1 }],
      })),
  }) as unknown as Summary;
const total = (outgoing: string) =>
  ({ totals: [{ currency: "COP", outgoing }], groups: [] }) as unknown as Summary;
/** An average carries its cents; these amounts have none to look at. */
const pesos = (amount: string | null | undefined) =>
  amount?.replace(/\.00$/, "") ?? null;
const NO_BILLS = { bills: [], occurrences: [] } as unknown as BillsView;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-26T18:30:00-05:00"));
});
afterEach(() => vi.useRealTimers());

describe("one month, day by day", () => {
  const days = byDay({
    "2026-10-02": "50",
    "2026-11-01": "1000",
    "2026-11-28": "400",
    "2026-12-01": "1200",
    "2026-12-26": "300",
  });

  it("is what went out, against the same days of the month before", () => {
    const standing = runStanding(viewOf(), {
      days,
      earlier: [total("1000")],
      bills: NO_BILLS,
    });

    expect(standing.title).toBe("¿Cómo voy?");
    expect([standing.spent, standing.incoming]).toEqual(["1500", "20"]);
    expect(pesos(standing.previous)).toBe("1000");
    expect(standing.than).toBe("que en noviembre a esta altura");
    expect(standing.lines.days).toHaveLength(31);
    expect(standing.lines.current).toHaveLength(26);
    // Its last point is the figure above it, and the earlier one's is the
    // figure it is compared with.
    expect(standing.lines.current.at(-1)).toBe("1500");
    expect(pesos(standing.lines.before?.[25])).toBe("1000");
    expect(pesos(standing.lines.before?.[30])).toBe("1400");
  });

  it("averages only the months lived whole", () => {
    const standing = runStanding(viewOf({ comparar: "promedio" }), {
      days: byDay({
        "2026-09-19": "10",
        "2026-10-01": "600",
        "2026-11-01": "1000",
        "2026-12-01": "1200",
      }),
      earlier: [total("1000"), total("600"), total("10")],
      bills: NO_BILLS,
    });

    expect(standing.compared).toEqual([0, 1]);
    expect(pesos(standing.previous)).toBe("800");
    expect(standing.than).toBe("que tu promedio de 2 meses a esta altura");
  });

  it("says since when there is data instead of hiding a month begun half way", () => {
    const standing = runStanding(viewOf(), {
      days: byDay({ "2026-11-19": "100", "2026-12-01": "1200" }),
      earlier: [total("100")],
      bills: NO_BILLS,
    });

    expect(pesos(standing.previous)).toBe("100");
    expect(standing.since).toBe("2026-11-19");
    expect(standing.estimate).toBeNull();
    expect(standing.waiting).toBe("history");
  });

  it("compares with nothing when this is the first month", () => {
    const standing = runStanding(viewOf(), {
      days: byDay({ "2026-12-01": "1200" }),
      earlier: [total("0")],
      bills: NO_BILLS,
    });

    expect(standing.previous).toBeNull();
    expect(standing.lines.before).toBeNull();
  });

  it("asks how a month closed once it is over, and estimates nothing", () => {
    const standing = runStanding(viewOf({ periodo: "mes-pasado" }), {
      days,
      earlier: [total("50")],
      bills: NO_BILLS,
    });

    expect(standing.title).toBe("¿Cómo cerró noviembre?");
    expect(standing.than).toBe("que en octubre");
    expect(standing.lines.current).toHaveLength(30);
    expect(pesos(standing.lines.before?.at(-1))).toBe("50");
    expect([standing.estimate, standing.waiting]).toEqual([null, null]);
  });

  it("ends a shorter month on the whole of a longer one before it", () => {
    vi.setSystemTime(new Date("2027-03-31T12:00:00-05:00"));
    const february = runStanding(viewOf({ periodo: "mes-pasado" }), {
      days: byDay({ "2027-01-01": "100", "2027-01-31": "70", "2027-02-01": "90" }),
      earlier: [total("170")],
      bills: NO_BILLS,
    });
    expect(february.lines.days).toHaveLength(28);
    expect(pesos(february.lines.before?.at(-1))).toBe("170");

    // And on the 31st of March, February is all of February.
    const march = runStanding(viewOf(), {
      days: byDay({ "2027-02-01": "90", "2027-02-28": "10", "2027-03-31": "5" }),
      earlier: [total("100")],
      bills: NO_BILLS,
    });
    expect(march.lines.current).toHaveLength(31);
    expect(pesos(march.lines.before?.[30])).toBe("100");
  });

  it("crosses the year", () => {
    vi.setSystemTime(new Date("2027-01-10T12:00:00-05:00"));
    const january = runStanding(viewOf(), {
      days: byDay({ "2026-12-01": "500", "2027-01-02": "90" }),
      earlier: [total("500")],
      bills: NO_BILLS,
    });

    expect(january.than).toBe("que en diciembre a esta altura");
    expect(january.spent).toBe("90");
    expect(january.estimate).not.toBeNull();
  });
});

describe("custom dates", () => {
  it("are held up against the same number of days just before", () => {
    const standing = runStanding(
      viewOf({ periodo: "custom", from: "2026-12-10", to: "2026-12-12" }),
      {
        days: byDay({ "2026-11-20": "1", "2026-12-08": "40", "2026-12-11": "90" }),
        earlier: [total("40")],
        bills: NO_BILLS,
      },
    );

    expect(standing.title).toBe("¿Cuánto gasté?");
    expect(standing.lines.days).toEqual(["2026-12-10", "2026-12-11", "2026-12-12"]);
    expect(standing.lines.before?.map(pesos)).toEqual(["0", "40", "40"]);
    expect(standing.than).toBe("que del 7 al 9 de dic");
  });
});

describe("several months", () => {
  const days = byDay({
    "2026-10-01": "1000",
    "2026-11-01": "2000",
    "2026-12-01": "2600",
  });

  it("asks what a normal one costs, and leaves the running one out of it", () => {
    const standing = monthsStanding(viewOf({ periodo: "6-meses" }), {
      days,
      bills: NO_BILLS,
    });

    expect(standing.title).toBe("¿Cuánto cuesta un mes normal?");
    // July to September have no data, so they are not months of nothing.
    expect(standing.months.map((month) => month.key)).toEqual([
      "2026-10",
      "2026-11",
      "2026-12",
    ]);
    expect(pesos(standing.normal)).toBe("1500");
    expect(standing.running?.total).toBe("2600");
    expect(pesos(standing.estimate?.total)).toBe("3100");
  });

  it("without a closed month, only says what was spent", () => {
    const standing = monthsStanding(viewOf({ periodo: "3-meses" }), {
      days: byDay({ "2026-12-01": "2600" }),
      bills: NO_BILLS,
    });

    expect(standing.title).toBe("¿Cuánto gasté?");
    expect([pesos(standing.normal), standing.spent]).toEqual([null, "2600"]);
  });

  it("counts a custom period only between its dates", () => {
    const standing = monthsStanding(
      viewOf({ periodo: "custom", from: "2026-10-15", to: "2026-12-20" }),
      { days, bills: NO_BILLS },
    );

    expect(standing.spent).toBe("4600");
    expect(standing.months[0]).toMatchObject({ key: "2026-10", total: "0" });
    expect(standing.over.map((month) => month.key)).toEqual(["2026-11"]);
    expect(standing.estimate).toBeNull();
  });

  it("asks what changed of the last closed one, against the ones before it", () => {
    const { over } = monthsStanding(viewOf({ periodo: "6-meses" }), {
      days,
      bills: NO_BILLS,
    });

    expect(closedComparison(over)).toEqual({
      now: monthRange("2026-11"),
      before: monthRange("2026-10"),
      stretches: 1,
      title: "Qué cambió en noviembre",
      reference: "que en octubre",
    });
    expect(closedComparison(over.slice(1))).toBeNull();
  });
});

describe("what a view can answer for", () => {
  it("leaves the bills out when one account is chosen and a bill names none", () => {
    const bills = {
      bills: [{ direction: "outgoing", currency: "COP", account_id: null }],
      occurrences: [],
    } as unknown as BillsView;

    expect(usableBills(bills, viewOf())).toBe(bills);
    expect(usableBills(bills, viewOf({ cuenta: "ahorros" }))).toBeNull();
  });

  it("shows the plan only for the month and accounts it is about", () => {
    const plan = { currency: "COP" } as Allowance;

    expect(allowanceFor(plan, viewOf())).toBe(plan);
    expect(allowanceFor(plan, viewOf({ periodo: "mes-pasado" }))).toBeNull();
    expect(allowanceFor(plan, viewOf({ periodo: "6-meses" }))).toBeNull();
    expect(allowanceFor(plan, viewOf({ cuenta: "ahorros" }))).toBeNull();
  });

  it("knows a window with no data from one that began half way", () => {
    const november = monthRange("2026-11") ?? { from: 0, to: 0 };
    const from = (day: string) => [{ day, outgoing: "1", incoming: "0" }];

    expect(coverageOf(from("2026-11-05"), november)).toBe("whole");
    expect(coverageOf(from("2026-11-06"), november)).toBe("partial");
    expect(coverageOf(from("2026-12-01"), november)).toBe("none");
    expect(coverageOf([], november)).toBe("none");
  });
});
