import { describe, expect, it } from "vitest";
import { type EntryFields, entryProblems } from "@/movements/entry";
import { OUTSIDE } from "@/transfers/sides";

const spent: EntryFields = {
  kind: "outgoing",
  amount: "12.000",
  counterparty: "Tienda",
  occurredAt: "2026-12-20T10:30",
  from: "",
  to: "",
};

describe("lo que falta en un movimiento escrito a mano", () => {
  it("nada, cuando está completo", () => {
    expect(entryProblems(spent)).toEqual({});
    expect(
      entryProblems({ ...spent, kind: "transfer", from: "a", to: OUTSIDE }),
    ).toEqual({});
  });

  it("dice cada cosa en su campo, todas a la vez", () => {
    const wrong = entryProblems({
      ...spent,
      amount: "0",
      counterparty: "  ",
      occurredAt: "",
    });
    expect(Object.keys(wrong).sort()).toEqual(["amount", "counterparty", "occurredAt"]);
  });

  it("no se queja de lo que ese tipo no muestra", () => {
    const wrong = entryProblems({ ...spent, kind: "transfer", counterparty: "" });
    expect(Object.keys(wrong).sort()).toEqual(["from", "to"]);
    expect(entryProblems({ ...spent, from: "", to: "" })).toEqual({});
  });

  it("un traslado que no toca ninguna cuenta no mueve nada", () => {
    const wrong = entryProblems({
      ...spent,
      kind: "transfer",
      from: OUTSIDE,
      to: OUTSIDE,
    });
    expect(wrong.to).toContain("una cuenta tuya");
  });
});
