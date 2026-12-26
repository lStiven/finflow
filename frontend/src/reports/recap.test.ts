import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Summary } from "@/api/queries";
import { recapMonth, recapOf, wantsRecap } from "@/reports/recap";

const totals = (outgoing: string, incoming = "0") => [
  { currency: "COP", outgoing, incoming, net: "0", movements: 1 },
];
const summary = (groups: [string | null, string, string?][]) =>
  ({
    groups: groups.map(([key, outgoing, incoming]) => ({
      key,
      label: key,
      movements: 1,
      totals: totals(outgoing, incoming),
    })),
  }) as unknown as Summary;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-03T10:00:00-05:00"));
});
afterEach(() => vi.useRealTimers());

describe("when it is offered", () => {
  it("the first week, of the month before, over a year's end too", () => {
    expect(recapMonth("2027-01-01")).toBe("2026-12");
    expect(recapMonth("2026-12-07")).toBe("2026-11");
    expect(recapMonth("2026-12-08")).toBeNull();
  });

  it("only over the view it opens on, and until it is closed", () => {
    const open = () => false;
    expect(wantsRecap({}, open)).toBe("2026-12");
    expect(wantsRecap({ periodo: "mes" }, open)).toBe("2026-12");
    expect(wantsRecap({ categoria: "fuel" }, open)).toBeNull();
    expect(wantsRecap({}, (month) => month === "2026-12")).toBeNull();
  });
});

describe("what it says", () => {
  const lived = summary([
    ["2026-11-02", "300"],
    ["2026-12-01", "900", "2000"],
    ["2026-12-31", "100"],
    ["2027-01-02", "50"],
  ]);
  const categories = summary([
    [null, "500"],
    ["fuel", "100"],
    ["other", "400"],
    ["restaurants", "200"],
  ]);
  const recap = (over = {}) =>
    recapOf({ month: "2026-12", lived, categories, currency: "COP", ...over });

  it("is the closed month, its heaviest and the one before", () => {
    expect(recap()).toEqual({
      month: "2026-12",
      spent: "1000",
      incoming: "2000",
      heaviest: [
        { key: "other", amount: "400" },
        { key: "restaurants", amount: "200" },
      ],
      previous: "300",
    });
  });

  it("is nothing for a month begun half way, empty, or in another currency", () => {
    expect(recap({ lived: summary([["2026-12-19", "10"]]) })).toBeNull();
    expect(recap({ lived: summary([["2026-11-02", "10"]]) })).toBeNull();
    expect(recap({ currency: "USD" })).toBeNull();
  });

  it("does not compare with a month nobody was here for", () => {
    expect(recap({ lived: summary([["2026-12-02", "10"]]) })?.previous).toBeNull();
  });
});
