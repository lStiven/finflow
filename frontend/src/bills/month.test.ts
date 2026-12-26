import { describe, expect, it } from "vitest";
import type {
  Bill,
  BillOccurrence,
  BillsSettlement,
  BillsView,
  ChargeCandidate,
} from "@/api/queries";
import {
  changesBetween,
  doneLabel,
  isMonthPaid,
  nextUp,
  readMonth,
  splitBills,
  tallyDone,
  unansweredIn,
  upcomingLabel,
  whoAnswers,
} from "@/bills/month";

function bill(overrides: Partial<Bill> = {}): Bill {
  return {
    id: "gym",
    name: "Gimnasio",
    amount: "120000",
    currency: "COP",
    cadence: "monthly",
    starts_on: "2026-12-04",
    direction: "outgoing",
    account_id: null,
    category: null,
    variable_amount: false,
    merchant_id: null,
    reported_by_bank: false,
    status: "active",
    autopay: false,
    autopay_from: null,
    frozen: false,
    next_occurrence: null,
    ...overrides,
  };
}

function charge(overrides: Partial<BillOccurrence> = {}): BillOccurrence {
  return {
    bill_id: "gym",
    due_on: "2026-12-04",
    amount: "120000",
    currency: "COP",
    direction: "outgoing",
    state: "expected",
    ...overrides,
  };
}

function view(bills: Bill[], occurrences: BillOccurrence[]): BillsView {
  return {
    since: "2026-12-01",
    until: "2026-12-31",
    bills,
    occurrences,
    totals: [],
  };
}

const candidate: ChargeCandidate = {
  movement_id: "m1",
  counterparty: "SMARTFIT",
  amount: "120000",
  currency: "COP",
  occurred_on: "2026-12-05",
  quality: "likely",
};

function sweep(overrides: Partial<BillsSettlement> = {}): BillsSettlement {
  return { today: "2026-12-26", settled: [], proposals: [], ...overrides };
}

function read(
  month: BillsView,
  settlement?: BillsSettlement,
  answered: string[] = [],
  strays = true,
) {
  return readMonth({
    view: month,
    settlement,
    answered: new Set(answered),
    strays,
  });
}

describe("cada cobro está en un solo sitio", () => {
  it("lo atrasado pide respuesta y no se repite en la línea", () => {
    const month = read(
      view(
        [bill(), bill({ id: "rent" })],
        [
          charge({ state: "overdue" }),
          charge({ bill_id: "rent", due_on: "2026-12-30" }),
        ],
      ),
    );

    expect(month.attention.map((each) => [each.kind, each.key])).toEqual([
      ["overdue", "gym:2026-12-04"],
    ]);
    expect(month.upcoming.map((each) => each.bill_id)).toEqual(["rent"]);
    expect(month.done).toEqual([]);
  });

  it("una cuenta cerrada manda sobre lo atrasado, y es una pregunta por factura", () => {
    const month = read(
      view(
        [bill({ frozen: true })],
        [
          charge({ state: "overdue" }),
          charge({ due_on: "2026-12-18" }),
          charge({ due_on: "2026-12-01", state: "paid" }),
        ],
      ),
    );

    expect(month.attention).toHaveLength(1);
    expect(month.attention[0]).toMatchObject({ kind: "frozen" });
    expect(month.upcoming).toEqual([]);
    // What was already paid stays paid: closing the account does not undo it.
    expect(month.done).toHaveLength(1);
  });

  it("un cobro atrasado con movimientos parecidos es una sola pregunta", () => {
    const occurrence = charge({ state: "overdue" });
    const month = read(
      view([bill()], [occurrence]),
      sweep({
        proposals: [
          {
            bill_id: "gym",
            bill_name: "Gimnasio",
            occurrence,
            candidates: [candidate],
          },
        ],
      }),
    );

    expect(month.attention).toHaveLength(1);
    expect(month.attention[0]).toMatchObject({
      kind: "overdue",
      candidates: [{ movement_id: "m1" }],
    });
  });

  it("«ninguno de estos» devuelve el cobro a la línea", () => {
    const occurrence = charge({ due_on: "2026-12-28" });
    const settlement = sweep({
      proposals: [
        { bill_id: "gym", bill_name: "Gimnasio", occurrence, candidates: [candidate] },
      ],
    });
    const month = view([bill()], [occurrence]);

    expect(read(month, settlement).attention.map((each) => each.kind)).toEqual([
      "match",
    ]);
    expect(read(month, settlement).upcoming).toEqual([]);

    const after = read(month, settlement, ["gym:2026-12-28"]);
    expect(after.attention).toEqual([]);
    expect(after.upcoming).toHaveLength(1);
  });

  it("una propuesta ya enlazada deja de preguntar", () => {
    const settlement = sweep({
      proposals: [
        {
          bill_id: "gym",
          bill_name: "Gimnasio",
          occurrence: charge(),
          candidates: [candidate],
        },
      ],
    });
    const month = read(
      view([bill()], [charge({ state: "paid", settled_by: "matched" })]),
      settlement,
    );

    expect(month.attention).toEqual([]);
    expect(month.done).toHaveLength(1);
  });

  it("lo que se resolvió solo se avisa una vez, y luego es uno más de los listos", () => {
    const paid = charge({ state: "paid" });
    const settlement = sweep({
      settled: [{ action: "charged", bill: bill(), occurrence: paid }],
    });
    const month = view([bill()], [paid]);

    expect(read(month, settlement).attention.map((each) => each.kind)).toEqual([
      "settled",
    ]);
    expect(read(month, settlement).done).toEqual([]);
    expect(read(month, settlement, ["gym:2026-12-04"]).done).toHaveLength(1);
  });

  it("deshecho, ya no es noticia: vuelve a estar pendiente", () => {
    const settlement = sweep({
      settled: [
        { action: "charged", bill: bill(), occurrence: charge({ state: "paid" }) },
      ],
    });
    const month = read(view([bill()], [charge()]), settlement);

    expect(month.attention).toEqual([]);
    expect(month.upcoming).toHaveLength(1);
  });

  it("lo que se resolvió de otro mes solo se cuenta en el actual", () => {
    const settlement = sweep({
      settled: [
        {
          action: "matched",
          bill: bill(),
          occurrence: charge({ due_on: "2026-11-30", state: "paid" }),
        },
      ],
    });
    const month = view([bill()], []);

    expect(read(month, settlement, [], true).attention).toHaveLength(1);
    expect(read(month, settlement, [], false).attention).toEqual([]);
  });

  it("no pregunta por una factura que ya se borró o se puso en pausa", () => {
    const paid = charge({ due_on: "2026-11-30", state: "paid" });
    const settlement = sweep({
      proposals: ["2026-12-04", "2026-11-04"].map((due_on) => ({
        bill_id: "gym",
        bill_name: "Gimnasio",
        occurrence: charge({ due_on }),
        candidates: [candidate],
      })),
      settled: [{ action: "charged", bill: bill(), occurrence: paid }],
    });
    const kinds = (bills: Bill[]) =>
      read(view(bills, []), settlement).attention.map((each) => each.key);

    // Of this month and out of the view: it left with its bill.
    expect(kinds([bill()])).toEqual(["gym:2026-11-04", "gym:2026-11-30"]);
    // What was written can still be taken back while the bill exists.
    expect(kinds([bill({ status: "paused" })])).toEqual(["gym:2026-11-30"]);
    expect(kinds([])).toEqual([]);
  });

  it("lo atrasado va primero, lo que solo se avisa al final", () => {
    const paid = charge({ bill_id: "net", due_on: "2026-12-02", state: "paid" });
    const month = read(
      view(
        [bill(), bill({ id: "net" }), bill({ id: "old", frozen: true })],
        [
          paid,
          charge({ bill_id: "old", due_on: "2026-12-03" }),
          charge({ state: "overdue" }),
        ],
      ),
      sweep({
        settled: [{ action: "charged", bill: bill({ id: "net" }), occurrence: paid }],
      }),
    );

    expect(month.attention.map((each) => each.kind)).toEqual([
      "overdue",
      "frozen",
      "settled",
    ]);
  });
});

describe("lo que dice el grupo de los listos", () => {
  const plain = (amount: string, currency: string) => `${currency} ${amount}`;

  it("no cuenta como pagado uno que este mes no iba", () => {
    const tally = tallyDone([
      charge({ state: "paid", settled_amount: "135000.50" }),
      charge({ state: "paid", amount: "61000" }),
      charge({ state: "skipped", amount: "310000" }),
    ]);

    expect(doneLabel(tally, plain)).toBe("2 pagados, COP 196000.5 · 1 este mes no");
  });

  it("no suma lo que entra ni mezcla monedas", () => {
    const tally = tallyDone([
      charge({ state: "paid" }),
      charge({ state: "paid", currency: "USD", amount: "12.50" }),
      charge({ state: "paid", direction: "incoming", amount: "4200000" }),
    ]);

    expect(doneLabel(tally, plain)).toBe(
      "2 pagados, COP 120000, USD 12.5 · 1 recibido",
    );
  });
});

describe("lo que queda por venir", () => {
  it("dice cuántas no necesitan a nadie", () => {
    const bills = [
      bill(),
      bill({ id: "net", reported_by_bank: true }),
      bill({ id: "cell", merchant_id: "claro" }),
      bill({ id: "flix", autopay: true }),
    ];
    const upcoming = bills.map((each) => charge({ bill_id: each.id }));

    expect(upcomingLabel(upcoming, bills)).toBe(
      "4 pendientes. 2 los marca tu banco y 1 se cobra solo, sin que hagas nada.",
    );
    expect(upcomingLabel(upcoming.slice(0, 1), bills)).toBe("1 pendiente.");
  });

  it("y quién responde cada una", () => {
    expect(whoAnswers(charge(), bill())).toBe("lo marcas tú");
    expect(whoAnswers(charge(), bill({ reported_by_bank: true }))).toBe(
      "lo marca tu banco",
    );
    expect(whoAnswers(charge(), bill({ autopay: true }))).toBe("se cobra solo");
    // Armed from a later day: this charge is still its owner's.
    expect(
      whoAnswers(charge(), bill({ autopay: true, autopay_from: "2026-12-20" })),
    ).toBe("lo marcas tú");
  });
});

describe("cuándo está pagado el mes", () => {
  it("cuando no queda gasto sin responder; un ingreso pendiente no lo impide", () => {
    const salary = charge({ bill_id: "job", direction: "incoming" });

    expect(isMonthPaid(view([], [charge({ state: "paid" }), salary]))).toBe(true);
    expect(isMonthPaid(view([], [charge({ state: "paid" }), charge()]))).toBe(false);
  });

  it("saltarse todo no es haber pagado, y un mes sin cobros tampoco", () => {
    expect(isMonthPaid(view([], [charge({ state: "skipped" })]))).toBe(false);
    expect(isMonthPaid(view([], []))).toBe(false);
  });

  it("lo próximo es el primer cobro después del mes, sin inventarle fecha", () => {
    const next = (id: string, due_on: string, extra: Partial<Bill> = {}) =>
      bill({ id, next_occurrence: charge({ bill_id: id, due_on }), ...extra });

    expect(
      nextUp(
        view(
          [
            next("late", "2027-01-18"),
            next("first", "2027-01-04"),
            next("stopped", "2027-01-01", { frozen: true }),
            next("salary", "2027-01-02", { direction: "incoming" }),
            next("this-month", "2026-12-30"),
          ],
          [],
        ),
      )?.bill.id,
    ).toBe("first");
    expect(nextUp(view([bill()], []))).toBeNull();
  });
});

describe("el mes anterior", () => {
  it("cuenta lo que nadie respondió, sin la cuenta cerrada", () => {
    expect(
      unansweredIn(
        view(
          [bill(), bill({ id: "old", frozen: true })],
          [
            charge({ state: "overdue" }),
            charge({ state: "paid", due_on: "2026-12-10" }),
            charge({ state: "skipped", due_on: "2026-12-11" }),
            charge({ bill_id: "old", state: "overdue" }),
          ],
        ),
      ),
    ).toBe(1);
  });
});

describe("qué cambió entre dos lecturas", () => {
  it("dice qué se respondió, qué se devolvió y qué es nuevo", () => {
    const before = view(
      [],
      [charge(), charge({ due_on: "2026-12-10", state: "paid" })],
    );
    const after = view(
      [],
      [
        charge({ state: "paid" }),
        charge({ due_on: "2026-12-10" }),
        charge({ bill_id: "new", due_on: "2026-12-20" }),
      ],
    );

    expect(changesBetween(before, after)).toEqual({
      settled: ["gym:2026-12-04"],
      reopened: ["gym:2026-12-10"],
      added: ["new:2026-12-20"],
    });
  });

  it("cambiar de mes no es un cambio de los cobros", () => {
    const january = { ...view([], [charge()]), since: "2027-01-01" };

    expect(changesBetween(view([], []), january)).toEqual({
      settled: [],
      reopened: [],
      added: [],
    });
  });
});

describe("mis facturas", () => {
  it("aparta las que están en pausa", () => {
    const { active, paused } = splitBills([
      bill(),
      bill({ id: "off", status: "paused" }),
    ]);

    expect(active.map((each) => each.id)).toEqual(["gym"]);
    expect(paused.map((each) => each.id)).toEqual(["off"]);
  });
});
