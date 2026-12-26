import { describe, expect, it } from "vitest";
import { arcsOf, slicePath } from "@/components/charts/ring";

describe("arcsOf", () => {
  it("goes round once, whatever the amounts are", () => {
    const arcs = arcsOf([3, 1]);
    expect(arcs).toEqual([
      { from: 0, to: 0.75 },
      { from: 0.75, to: 1 },
    ]);
  });

  it("has nowhere to put nothing", () => {
    expect(arcsOf([0, 0])).toEqual([
      { from: 0, to: 0 },
      { from: 0, to: 0 },
    ]);
  });
});

describe("slicePath", () => {
  const ring = { outer: 48, inner: 34, gap: 1.5 };

  it("takes the long way round past half", () => {
    expect(slicePath({ from: 0, to: 0.75 }, ring)).toContain("0 1 1");
    expect(slicePath({ from: 0, to: 0.25 }, ring)).toContain("0 0 1");
  });

  it("never turns a sliver inside out", () => {
    const [start = "", end = ""] =
      slicePath({ from: 0, to: 0.002 }, ring).match(/[\d.]+ [\d.]+(?= A| L)/g) ?? [];
    expect(Number(start.split(" ")[0])).toBeLessThan(Number(end.split(" ")[0]));
  });
});
