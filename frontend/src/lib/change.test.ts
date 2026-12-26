import { describe, expect, it } from "vitest";
import { changeBetween } from "@/lib/change";

const plain = (text: string | null | undefined) => text?.replace(/[\u00A0\u202F]/g, "");

describe("changeBetween", () => {
  it("gives the difference exactly, with its direction apart", () => {
    const change = changeBetween("2968900", "3740200", "COP");

    expect(change?.sign).toBe(1);
    expect(change?.amount).toBe("771300");
    expect(plain(change?.percent)).toBe("26%");
  });

  it("writes a small percentage with a decimal comma", () => {
    expect(plain(changeBetween("1000000", "1084000", "COP")?.percent)).toBe("8,4%");
  });

  it("drops the percentage when the base is small, never the amount", () => {
    // Compras went from $ 9.000 to $ 304.000: «3278%» is true and useless.
    const change = changeBetween("9000", "304000", "COP");

    expect(change?.percent).toBeNull();
    expect(change?.amount).toBe("295000");
  });

  it("drops a percentage too large to picture, even on a real base", () => {
    expect(changeBetween("100000", "1090700", "COP")?.percent).toBeNull();
    expect(plain(changeBetween("100000", "300000", "COP")?.percent)).toBe("200%");
  });

  it("measures the base in its own currency", () => {
    expect(plain(changeBetween("400", "500", "USD")?.percent)).toBe("25%");
    expect(changeBetween("5", "15", "USD")?.percent).toBeNull();
  });

  it("reads nothing as nothing, and from zero has no percentage", () => {
    expect(changeBetween("300000", "300000", "COP")).toEqual({
      sign: 0,
      amount: "0",
      percent: null,
    });
    expect(changeBetween("0", "300000", "COP")).toEqual({
      sign: 1,
      amount: "300000",
      percent: null,
    });
    expect(changeBetween("300000", "0", "COP")?.sign).toBe(-1);
  });

  it("says nothing about something that is not a figure", () => {
    expect(changeBetween("N/A", "1", "COP")).toBeNull();
  });
});
