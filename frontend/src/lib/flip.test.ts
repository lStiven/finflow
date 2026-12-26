import { describe, expect, it } from "vitest";
import { flipDelta } from "@/lib/flip";

describe("flipDelta", () => {
  it("pushes an element back to where it was", () => {
    expect(flipDelta({ x: 0, y: 300 }, { x: 0, y: 40 })).toEqual({ x: 0, y: 260 });
  });

  it("ignores sub-pixel drift", () => {
    expect(flipDelta({ x: 0, y: 40.4 }, { x: 0, y: 40 })).toBeNull();
  });
});
