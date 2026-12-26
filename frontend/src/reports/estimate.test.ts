import { describe, expect, it } from "vitest";
import type { Bill, BillOccurrence, BillsView } from "@/api/queries";
import { estimateClose, fixedIn, openBills } from "@/reports/estimate";

const at = (local: string) => Date.parse(`${local}:00-05:00`) / 1000;
const DECEMBER = { from: at("2026-12-01T00:00"), to: at("2026-12-26T19:00") };
const COP = { currency: "COP" };

const bill = (id: string, over: Partial<Bill> = {}) =>
  ({ id, name: id, account_id: "ahorros", category: "utilities", ...over }) as Bill;

const charge = (
  bill_id: string,
  due_on: string,
  amount: string,
  over: Partial<BillOccurrence> = {},
) =>
  ({
    bill_id,
    due_on,
    amount,
    currency: "COP",
    direction: "outgoing",
    state: "expected",
    ...over,
  }) as BillOccurrence;

const paid = (bill_id: string, due_on: string, amount: string, when: string) =>
  charge(bill_id, due_on, amount, {
    state: "paid",
    settled_amount: amount,
    settled_at: at(when),
    movement_id: `m-${bill_id}-${due_on}`,
  });

const view = (occurrences: BillOccurrence[], bills = [bill("luz"), bill("arriendo")]) =>
  ({ bills, occurrences }) as unknown as BillsView;

describe("fixedIn", () => {
  it("counts a bill in the month its money moved, not the one it was due", () => {
    const bills = view([
      paid("arriendo", "2026-11-30", "1000", "2026-12-02T09:00"),
      paid("luz", "2026-12-28", "200", "2026-12-30T09:00"),
    ]);

    expect(fixedIn(bills, DECEMBER, COP, "5000")).toBe("1000");
  });

  it("leaves out what moved no money, came in, or is in another currency", () => {
    const bills = view([
      { ...paid("luz", "2026-12-05", "10", "2026-12-05T09:00"), movement_id: null },
      {
        ...paid("luz", "2026-12-06", "20", "2026-12-06T09:00"),
        direction: "incoming",
      } as BillOccurrence,
      {
        ...paid("luz", "2026-12-07", "40", "2026-12-07T09:00"),
        currency: "USD",
      } as BillOccurrence,
      charge("luz", "2026-12-08", "80", { state: "skipped" }),
    ]);

    expect(fixedIn(bills, DECEMBER, COP, "5000")).toBe("0");
  });

  it("reads what was really charged, and never more than was spent", () => {
    const bills = view([
      {
        ...paid("luz", "2026-12-05", "100", "2026-12-05T09:00"),
        settled_amount: "130",
      },
    ]);

    expect(fixedIn(bills, DECEMBER, COP, "5000")).toBe("130");
    expect(fixedIn(bills, DECEMBER, COP, "90")).toBe("90");
  });

  it("follows the filters of the screen", () => {
    const bills = view(
      [
        paid("luz", "2026-12-05", "100", "2026-12-05T09:00"),
        paid("gym", "2026-12-05", "7", "2026-12-05T09:00"),
      ],
      [bill("luz"), bill("gym", { category: "health", account_id: "tarjeta" })],
    );

    expect(fixedIn(bills, DECEMBER, { ...COP, category: "health" }, "500")).toBe("7");
    expect(fixedIn(bills, DECEMBER, { ...COP, accountId: "ahorros" }, "500")).toBe(
      "100",
    );
  });
});

describe("openBills", () => {
  it("adds only what is still to come this month, and counts the unanswered apart", () => {
    const { pending, unanswered } = openBills(
      view([
        paid("arriendo", "2026-12-01", "1000", "2026-12-01T09:00"),
        charge("luz", "2026-12-20", "50", { state: "overdue" }),
        // Within its days of grace, but its day went by: maybe it was paid.
        charge("luz", "2026-12-25", "60"),
        charge("luz", "2026-12-28", "200"),
        charge("arriendo", "2027-01-01", "1000"),
      ]),
      "2026-12",
      "2026-12-26",
      COP,
    );

    expect(pending.map((entry) => entry.amount)).toEqual(["200"]);
    expect(unanswered).toBe(2);
  });
});

describe("estimateClose", () => {
  const base = {
    spent: "3740200",
    fixed: "1634900",
    pending: [
      { key: "a", name: "Energía", dueOn: "2026-12-28", amount: "142000" },
      { key: "b", name: "Streaming", dueOn: "2026-12-29", amount: "44900" },
    ],
    unanswered: 0,
    day: 26,
    monthDays: 31,
    currency: "COP",
    wholeMonthBefore: true,
  };

  it("adds what was spent, the bills to come and the pace of the rest", () => {
    const estimate = estimateClose(base);

    expect(estimate?.daysLeft).toBe(5);
    expect(estimate?.pace).toBe("80973.08");
    expect(estimate?.rest).toBe("404865.38");
    expect(estimate?.total).toBe("4331965.38");
    expect(estimate?.rounded).toBe("4332000");
  });

  it("never counts a paid bill twice: it is spent, and it is not in the pace", () => {
    // Everything spent so far was one bill, so nothing goes on being spent.
    const estimate = estimateClose({ ...base, fixed: base.spent, pending: [] });

    expect(estimate?.rest).toBe("0.00");
    expect(estimate?.total).toBe("3740200");
  });

  it("says nothing before the 7th, nor without a whole month behind", () => {
    expect(estimateClose({ ...base, day: 6 })).toBeNull();
    expect(estimateClose({ ...base, day: 7 })).not.toBeNull();
    expect(estimateClose({ ...base, wholeMonthBefore: false })).toBeNull();
  });

  it("on the last day adds no more days", () => {
    expect(estimateClose({ ...base, day: 31, pending: [] })?.total).toBe("3740200");
  });
});
