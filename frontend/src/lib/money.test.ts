import { describe, expect, it } from "vitest";
import {
  averageOf,
  compareAmounts,
  describeBalance,
  differenceOf,
  dividedBy,
  formatMoney,
  formatSignedMoney,
  isZero,
  roundedTo,
  shareOf,
  signOf,
  sumOf,
} from "@/lib/money";

/**
 * These are the rules `docs/frontend-integration.md` says the interface may
 * not break, tested where they are decided. The Python half has its own tests
 * for the same rules; this is the half that decides what a person sees.
 */

/**
 * `Intl` separates the symbol from the digits with a no-break space (U+00A0),
 * not an ordinary one. That is its business, not a rule of this app, so the
 * assertions below normalise it and stay readable.
 */
function plain(text: string): string {
  return text.replace(/[\u00A0\u202F]/g, " ");
}

function normalised(reading: ReturnType<typeof describeBalance>) {
  return { ...reading, text: plain(reading.text) };
}

describe("formatMoney", () => {
  it("formats COP without decimals, which is what its smallest unit is", () => {
    expect(plain(formatMoney("919500", "COP"))).toBe("$ 919.500");
  });

  it("keeps two decimals for a currency that has cents", () => {
    expect(plain(formatMoney("45000.50", "USD"))).toBe("US$ 45.000,50");
  });

  it("never loses precision, because it never goes through a float", () => {
    // Number("9007199254740993.99") rounds to ...994. A ledger cannot.
    expect(plain(formatMoney("9007199254740993.99", "USD"))).toBe(
      "US$ 9.007.199.254.740.993,99",
    );
  });

  it("shows what the server said rather than throwing on a bad amount", () => {
    expect(plain(formatMoney("N/A", "COP"))).toBe("N/A COP");
  });

  it("degrades to the raw code rather than throwing on a bad currency", () => {
    // Intl.NumberFormat raises a RangeError here; one odd field must not take
    // a whole screen of balances down with it. Two decimals is the fallback:
    // an unknown currency is far more likely to have cents than not.
    expect(plain(formatMoney("919500", "NOT-A-CURRENCY"))).toBe(
      "919.500,00 NOT-A-CURRENCY",
    );
  });
});

describe("formatSignedMoney", () => {
  it("marks a positive net explicitly", () => {
    expect(plain(formatSignedMoney("2354700", "COP"))).toBe("+$ 2.354.700");
  });

  it("marks a month that spent more than it took in", () => {
    expect(plain(formatSignedMoney("-412000", "COP"))).toBe("-$ 412.000");
  });

  it("leaves zero unsigned", () => {
    expect(plain(formatSignedMoney("0", "COP"))).toBe("$ 0");
  });
});

describe("signOf", () => {
  it.each([
    ["158800", 1],
    ["-158800", -1],
    ["0", 0],
    ["0.00", 0],
    ["-0", 0],
    ["-0.00", 0],
    ["0.01", 1],
    ["-0.01", -1],
  ])("reads %s as %i", (amount, expected) => {
    expect(signOf(amount)).toBe(expected);
  });

  it("agrees with isZero", () => {
    expect(isZero("-0.00")).toBe(true);
    expect(isZero("0.01")).toBe(false);
  });
});

describe("describeBalance", () => {
  it("reads a credit card's positive balance as money owed, sign unflipped", () => {
    // Rule 4: never show a liability with the sign changed. "158800" on a
    // credit card means you owe 158.800.
    expect(normalised(describeBalance("158800", "COP", "liability"))).toEqual({
      text: "$ 158.800",
      tone: "negative",
      label: "Debes",
    });
  });

  it("reads a paid-off card as settled, not as a debt of zero", () => {
    expect(normalised(describeBalance("0", "COP", "liability"))).toEqual({
      text: "$ 0",
      tone: "neutral",
      label: "Al día",
    });
  });

  it("reads an overpaid card as money in your favour", () => {
    expect(normalised(describeBalance("-50000", "COP", "liability"))).toEqual({
      text: "-$ 50.000",
      tone: "positive",
      label: "A favor",
    });
  });

  it("reads an asset balance as available", () => {
    expect(normalised(describeBalance("919500", "COP", "asset"))).toEqual({
      text: "$ 919.500",
      tone: "positive",
      label: "Disponible",
    });
  });

  it("explains a negative asset instead of calling it an error", () => {
    // Legitimate when no opening balance was declared: the history is
    // incomplete, not wrong.
    expect(normalised(describeBalance("-30000", "COP", "asset"))).toEqual({
      text: "-$ 30.000",
      tone: "negative",
      label: "Sin saldo inicial",
    });
  });
});

describe("differenceOf", () => {
  it("subtracts exactly, where floats would not", () => {
    expect(differenceOf("0.3", "0.1")).toBe("0.2");
    expect(differenceOf("900000.00", "105882.35")).toBe("794117.65");
  });

  it("keeps the sign and drops trailing zeros", () => {
    expect(differenceOf("100", "250.50")).toBe("-150.5");
    expect(differenceOf("-20", "-20")).toBe("0");
    expect(differenceOf("+5", ".25")).toBe("4.75");
  });

  it("refuses what it cannot read rather than guessing", () => {
    expect(differenceOf("abc", "1")).toBeNull();
    expect(differenceOf("1.0000001", "1")).toBeNull();
  });
});

describe("sumOf", () => {
  it("adds exactly, where floats would not", () => {
    expect(sumOf(["0.1", "0.2"])).toBe("0.3");
    expect(sumOf(["120000", "61000.50", "0.50"])).toBe("181001");
  });

  it("is zero for nothing, and null for what it cannot read", () => {
    expect(sumOf([])).toBe("0");
    expect(sumOf(["10", "abc"])).toBeNull();
  });
});

describe("averageOf", () => {
  it("is exact where a float is not", () => {
    // Through floats this one loses its last digits.
    expect(averageOf(["9007199254740993.10", "9007199254740993.30"])).toBe(
      "9007199254740993.20",
    );
  });

  it("rounds once, to the cent, half away from zero", () => {
    expect(averageOf(["100", "100", "101"])).toBe("100.33");
    expect(averageOf(["0.01", "0.02"])).toBe("0.02");
    expect(averageOf(["-0.01", "-0.02"])).toBe("-0.02");
  });

  it("has no answer for nothing, or for something that is not a figure", () => {
    expect(averageOf([])).toBeNull();
    expect(averageOf(["100", "N/A"])).toBeNull();
  });
});

describe("dividedBy", () => {
  it("splits an amount over days, and refuses to split it over none", () => {
    expect(dividedBy("1000000", 3)).toBe("333333.33");
    expect(dividedBy("1000000", 0)).toBeNull();
    expect(dividedBy("5", 1000)).toBe("0.01");
  });
});

describe("shareOf", () => {
  it("multiplies before it divides, so a rate never brings its own error", () => {
    // 2.105.300 over 26 days, for the 5 that are left. Rounding the daily rate
    // first would give 404865.40.
    expect(shareOf("2105300", 5, 26)).toBe("404865.38");
    expect(shareOf("100", 0, 26)).toBe("0.00");
    expect(shareOf("100", 5, 0)).toBeNull();
  });
});

describe("roundedTo", () => {
  it("reads an estimate in thousands, half away from zero", () => {
    expect(roundedTo("4331965.38", 1000)).toBe("4332000");
    expect(roundedTo("1500", 1000)).toBe("2000");
    expect(roundedTo("-1500", 1000)).toBe("-2000");
    expect(roundedTo("12.40", 1)).toBe("12");
  });
});

describe("compareAmounts", () => {
  it("compares as figures, not as text", () => {
    expect(compareAmounts("9", "10")).toBe(-1);
    expect(compareAmounts("10.0", "10")).toBe(0);
    expect(compareAmounts("9007199254740993", "9007199254740992")).toBe(1);
  });
});
