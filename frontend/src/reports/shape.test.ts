/** The shaping rules, against payloads shaped like the ones the API sends. */

import { describe, expect, it } from "vitest";
import type { Summary, Trend } from "@/api/queries";
import { categoryTone } from "@/components/charts/palette";
import {
  bucketDrilldown,
  bucketsOf,
  drilldown,
  rankedRows,
  type View,
} from "@/reports/shape";

const AUGUST_START = 1_785_560_400;
const SEPTEMBER_START = 1_788_238_800;

const VIEW: View = {
  range: { from: AUGUST_START, to: SEPTEMBER_START },
  previous: { from: 1_782_882_000, to: AUGUST_START },
  windows: [{ from: 1_782_882_000, to: AUGUST_START }],
  running: false,
  mode: "run",
  month: "2026-08",
  currency: "COP",
};

function totals(outgoing: string, incoming = "0") {
  return [
    {
      currency: "COP",
      incoming,
      outgoing,
      net: String(Number(incoming) - Number(outgoing)),
      movements: 1,
    },
  ];
}

function summary(over: Partial<Summary> = {}): Summary {
  return {
    group_by: "category",
    timezone: "America/Bogota",
    order: "amount",
    totals: totals("100"),
    groups: [],
    others: null,
    folded: 0,
    previous_totals: null,
    previous_starts_at: null,
    previous_ends_at: null,
    ...over,
  } as Summary;
}

function trend(over: Partial<Trend> = {}): Trend {
  return {
    interval: "week",
    dimension: "category",
    timezone: "America/Bogota",
    starts_at: AUGUST_START,
    ends_at: SEPTEMBER_START,
    buckets: [
      {
        key: "b0",
        starts_at: AUGUST_START,
        ends_at: AUGUST_START + 604_800,
        partial: false,
      },
      {
        key: "b1",
        starts_at: AUGUST_START + 604_800,
        ends_at: SEPTEMBER_START,
        partial: true,
      },
    ],
    series: [],
    others: null,
    folded: 0,
    totals: [],
    ...over,
  } as Trend;
}

describe("bucketsOf", () => {
  it("names a week by the date it opens, not by its ISO key", () => {
    const buckets = bucketsOf(trend(), "week");

    expect(buckets[0]?.full).toMatch(/^Semana del /);
    expect(buckets[1]?.partial).toBe(true);
  });
});

describe("rankedRows", () => {
  const group = (key: string | null, outgoing: string, incoming = "0") => ({
    key,
    label: key ?? "Unattributed",
    movements: 1,
    totals: totals(outgoing, incoming),
  });
  const rowsOf = (groups: ReturnType<typeof group>[]) =>
    rankedRows(summary({ groups }), {
      currency: "COP",
      tone: categoryTone,
      label: (each) => each.key ?? "Sin comercio",
      onPick: (each) => (each.key === null ? undefined : () => {}),
    });

  it("lists every bucket, largest first, and folds none away", () => {
    const groups = Array.from({ length: 9 }, (_, at) => group(`c${at}`, `${at + 1}00`));

    expect(rowsOf(groups).map((row) => row.key)).toEqual([
      "c8",
      "c7",
      "c6",
      "c5",
      "c4",
      "c3",
      "c2",
      "c1",
      "c0",
    ]);
  });

  it("scales every bar against the largest row", () => {
    const rows = rowsOf([group("groceries", "50"), group("fuel", "200")]);
    expect(rows.map((row) => row.fill)).toEqual([1, 0.25]);
  });

  it("keeps unplaced spending as a row of its own, with nothing to filter by", () => {
    const [unplaced, placed] = rowsOf([group(null, "80"), group("fuel", "20")]);

    expect(unplaced).toMatchObject({
      label: "Sin comercio",
      amount: "80",
      tone: categoryTone(null),
    });
    expect(unplaced?.onPick).toBeUndefined();
    expect(placed?.onPick).toBeDefined();
  });

  it("drops a bucket that spent nothing in the chosen currency", () => {
    const dollars = {
      ...group("travel", "0"),
      totals: [
        { currency: "USD", incoming: "0", outgoing: "90", net: "-90", movements: 1 },
      ],
    };
    const rows = rowsOf([group("income", "0", "500"), dollars, group("fuel", "20")]);

    expect(rows.map((row) => row.key)).toEqual(["fuel"]);
  });
});

describe("drilldown", () => {
  it("lands on the last day the window covers, not the one after it", () => {
    // The window's upper bound is exclusive; the list's is an inclusive day.
    const search = drilldown(VIEW);

    expect(search.from).toBe("2026-08-01");
    expect(search.to).toBe("2026-08-31");
    expect(search.transfers).toBe("exclude");
  });

  it("carries what the screen is filtered by, and only the day picked", () => {
    const search = drilldown({
      ...VIEW,
      category: "fuel",
      merchantId: "terpel",
      day: "2026-08-05",
    });

    expect(search).toMatchObject({
      category: "fuel",
      merchant: "terpel",
      from: "2026-08-05",
      to: "2026-08-05",
    });
  });
});

describe("bucketDrilldown", () => {
  it("lists one column: the days its bucket covers", () => {
    const week = {
      starts_at: AUGUST_START + 604_800,
      ends_at: AUGUST_START + 2 * 604_800,
    };
    const search = bucketDrilldown(VIEW, week, { direction: "outgoing" });

    expect([search.from, search.to]).toEqual(["2026-08-08", "2026-08-14"]);
    expect(search).toMatchObject({ direction: "outgoing", transfers: "exclude" });
  });

  /* A month bucket can begin before a custom range; the column only counts the overlap. */
  it("never reaches outside the window on screen", () => {
    const wide = {
      starts_at: AUGUST_START - 10 * 86_400,
      ends_at: SEPTEMBER_START + 86_400,
    };
    const search = bucketDrilldown(VIEW, wide);

    expect([search.from, search.to]).toEqual(["2026-08-01", "2026-08-31"]);
  });
});
