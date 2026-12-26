import { describe, expect, it } from "vitest";
import { readDrag, SWIPE_COMMIT, swipeOffset, swipeOutcome } from "@/lib/swipe";

describe("swiping a row", () => {
  it("does not decide until the finger has moved", () => {
    expect(readDrag(4, 6)).toBeNull();
  });

  it("leaves scrolling alone, and a diagonal counts as scrolling", () => {
    expect(readDrag(3, 30)).toBe("scroll");
    expect(readDrag(20, 20)).toBe("scroll");
    expect(readDrag(-30, 8)).toBe("swipe");
  });

  it("does nothing when let go short of the mark", () => {
    expect(swipeOutcome(SWIPE_COMMIT - 1)).toBeNull();
    expect(swipeOutcome(SWIPE_COMMIT)).toBe("right");
    expect(swipeOutcome(-SWIPE_COMMIT)).toBe("left");
  });

  it("follows the finger to the mark and resists past it, either way", () => {
    expect(swipeOffset(50)).toBe(50);
    expect(swipeOffset(SWIPE_COMMIT + 40)).toBe(SWIPE_COMMIT + 10);
    expect(swipeOffset(-SWIPE_COMMIT - 40)).toBe(-SWIPE_COMMIT - 10);
  });
});
