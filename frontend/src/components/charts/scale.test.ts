import { describe, expect, it } from "vitest";
import { compactAmount, roundTop } from "@/components/charts/scale";

describe("roundTop", () => {
  it("is a round figure over the highest one, never under it", () => {
    expect(roundTop(3_740_200)).toBe(4_000_000);
    expect(roundTop(63_000)).toBe(80_000);
    expect(roundTop(4_331_965)).toBe(5_000_000);
    expect(roundTop(0.4)).toBeCloseTo(0.5);
  });

  it("leaves air over a value that is already round", () => {
    expect(roundTop(4_000_000)).toBe(5_000_000);
    expect(roundTop(10_000_000)).toBe(12_000_000);
    expect(roundTop(99)).toBeGreaterThan(99);
  });

  it("still has a height with nothing to draw", () => {
    expect(roundTop(0)).toBe(1);
  });
});

it("says a tick short", () => {
  expect(compactAmount(0)).toBe("0");
  expect(compactAmount(1_500_000)).toMatch(/^1,5.M$/);
});
