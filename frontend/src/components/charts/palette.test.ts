import { describe, expect, it } from "vitest";
import {
  categoryTone,
  REMAINDER_FILL,
  UNPLACED_FILL,
} from "@/components/charts/palette";
import { CATEGORY_COPY } from "@/merchants/categories";

describe("categoryTone", () => {
  it("gives every shipped spending category a mark of its own", () => {
    const spending = Object.keys(CATEGORY_COPY).filter(
      (key) => !["income", "transfers"].includes(key),
    );
    const tones = spending.map(categoryTone);

    expect(new Set(tones).size).toBe(spending.length);
    // The remainder's grey is never some category's colour.
    expect(tones).not.toContain(REMAINDER_FILL);
  });

  it("gives a category somebody wrote one colour, always the same", () => {
    const tone = categoryTone("custom:mascotas");

    expect(categoryTone("custom:mascotas")).toBe(tone);
    // Dotted, so it is never mistaken for a shipped one of the same hue.
    expect(tone).toContain("dotted");
  });

  it("keeps spending with no merchant apart from a folded remainder", () => {
    expect(categoryTone(null)).toBe(UNPLACED_FILL);
    expect(categoryTone(null)).not.toBe(REMAINDER_FILL);
  });
});
