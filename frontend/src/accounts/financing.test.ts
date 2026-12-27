/**
 * The form's own arithmetic, which is one conversion and a list of refusals.
 *
 * The conversion is the dangerous half. Nobody writes `0.1956` on a form —
 * they write `19.56`, because that is what the bank printed — and the API
 * takes the fraction. Getting that wrong by a factor of a hundred is the
 * difference between a CDT and something that doubles every four months,
 * and the API's own guard only catches it in one direction.
 */

import { describe, expect, it } from "vitest";
import {
  emptyCharge,
  emptyInvestmentDraft,
  financingIssue,
  investmentPayload,
  isFinanceable,
  plainInvestment,
  toFraction,
  toPercent,
  validateInvestmentDraft,
} from "@/accounts/financing";

describe("toFraction", () => {
  it("moves the point two places without ever seeing a float", () => {
    // `19.56 / 100` is 0.19560000000000002 in IEEE 754, and a rate is the
    // slope of somebody's savings.
    expect(toFraction("19.56")).toBe("0.1956");
    expect(toFraction("1.5")).toBe("0.015");
    expect(toFraction("0.0345")).toBe("0.000345");
    expect(toFraction("100")).toBe("1.00");
    expect(toFraction("0")).toBe("0.00");
  });

  it("is empty for an empty field, so an optional rate stays optional", () => {
    expect(toFraction("")).toBe("");
    expect(toFraction("   ")).toBe("");
  });

  it("round-trips the rates the API sends back", () => {
    expect(toPercent("0.1956")).toBe("19.56");
    expect(toPercent("0.000345")).toBe("0.0345");
    expect(toPercent("0.015")).toBe("1.5");
    expect(toPercent("")).toBe("");
  });
});

describe("validateInvestmentDraft", () => {
  it("accepts a position with no rate, which is how renta variable works", () => {
    const draft = {
      ...emptyInvestmentDraft(),
      openedOn: "2026-01-10",
      statementDay: "10",
    };

    expect(validateInvestmentDraft(draft)).toEqual([]);
    expect(investmentPayload(draft).rate).toBeNull();
  });

  it("sends the fraction, the bare amounts and nothing it was not given", () => {
    const payload = investmentPayload({
      ...emptyInvestmentDraft(),
      ratePercent: "10.5",
      openedOn: "2026-01-10",
      statementDay: "10",
      charges: [
        { ...emptyCharge(), name: " Retención ", rate: "4" },
        { ...emptyCharge(), name: "Manejo", basis: "fixed", amount: "18500" },
      ],
    });

    expect(payload.rate).toEqual({ value: "0.105", basis: "effective_annual" });
    expect(payload.matures_on).toBeNull();
    // Left out, so the arithmetic starts today.
    expect(payload.accrue_from).toBeNull();
    expect(payload.charges).toEqual([
      {
        name: "Retención",
        basis: "earnings",
        rate: "0.04",
        amount: null,
        base: null,
        charged_to_balance: true,
      },
      {
        name: "Manejo",
        basis: "fixed",
        rate: null,
        amount: "18500",
        base: null,
        charged_to_balance: true,
      },
    ]);
  });

  it("saves a charge on a basis no longer offered exactly as it was stored", () => {
    const draft = {
      ...emptyInvestmentDraft(),
      openedOn: "2026-01-10",
      statementDay: "10",
      charges: [
        {
          ...emptyCharge(),
          name: "Póliza",
          basis: "insured_value" as const,
          rate: "0.029",
          base: "350000000",
        },
      ],
    };

    expect(validateInvestmentDraft(draft)).toEqual([]);
    expect(investmentPayload(draft).charges).toMatchObject([
      { basis: "insured_value", rate: "0.00029", base: "350000000" },
    ]);
  });

  it("catches a rate with zeros to spare, before the API does", () => {
    const issues = validateInvestmentDraft({
      ...emptyInvestmentDraft(),
      openedOn: "2026-01-10",
      statementDay: "10",
      ratePercent: "1956",
    });

    expect(issues.map((issue) => issue.field)).toEqual(["ratePercent"]);
  });

  it("refuses a cut day that is not a day of the month", () => {
    for (const statementDay of ["45", ""]) {
      expect(
        validateInvestmentDraft({
          ...emptyInvestmentDraft(),
          openedOn: "2026-01-10",
          statementDay,
        }),
      ).toHaveLength(1);
    }
  });

  it("refuses two charges under one name", () => {
    // They would be one key on the server, so the second would never be
    // charged at all — and nothing on screen would say so.
    const issues = validateInvestmentDraft({
      ...emptyInvestmentDraft(),
      ratePercent: "10.5",
      openedOn: "2026-01-10",
      statementDay: "10",
      charges: [
        { ...emptyCharge(), name: "Retención", rate: "4" },
        { ...emptyCharge(), name: "retención", basis: "fixed", amount: "1000" },
      ],
    });

    expect(issues.map((issue) => issue.field)).toEqual(["charges.1.name"]);
  });

  it("refuses withholding on a return nobody computes", () => {
    const issues = validateInvestmentDraft({
      ...emptyInvestmentDraft(),
      openedOn: "2026-01-10",
      statementDay: "10",
      charges: [{ ...emptyCharge(), name: "Retención", basis: "earnings", rate: "4" }],
    });

    expect(issues.map((issue) => issue.field)).toContain("ratePercent");
  });

  it("refuses a maturity before the opening", () => {
    const issues = validateInvestmentDraft({
      ...emptyInvestmentDraft(),
      openedOn: "2026-01-10",
      statementDay: "10",
      maturesOn: "2025-12-10",
    });

    expect(issues.map((issue) => issue.field)).toContain("maturesOn");
  });
});

describe("isFinanceable", () => {
  it("knows which kinds have a yield worth declaring", () => {
    expect(isFinanceable("investment")).toBe(true);
    // Withdrawn: one declared before keeps its balance and nothing else.
    expect(isFinanceable("mortgage")).toBe(false);
    expect(isFinanceable("loan")).toBe(false);
    // A credit card charges interest too, and is deliberately left out: it is
    // charged on whatever part of the statement went unpaid, which nothing
    // here knows.
    expect(isFinanceable("credit_card")).toBe(false);
    expect(isFinanceable("savings")).toBe(false);
  });
});

describe("los montos con puntos de miles", () => {
  it("salen como decimales, y lo vacío sigue vacío", () => {
    const charge = { ...emptyCharge(), amount: "18.500,5" };
    const blank = emptyCharge();
    const { charges } = plainInvestment({
      ...emptyInvestmentDraft(),
      charges: [charge, blank],
    });

    expect(charges[0]).toMatchObject({ id: charge.id, amount: "18500.5" });
    expect(charges[1]).toMatchObject({ id: blank.id, amount: "" });
  });

  it("cada campo encuentra su propio problema", () => {
    const issues = [
      { field: "openedOn" as const, message: "apertura" },
      { field: "charges.1.name" as const, message: "nombre" },
    ];

    expect(financingIssue(issues, "charges.1.name")).toBe("nombre");
    expect(financingIssue(issues, "charges.0.name")).toBeUndefined();
  });
});
