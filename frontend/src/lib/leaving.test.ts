import { describe, expect, it } from "vitest";
import { type Row, withLeavers } from "@/lib/leaving";

const id = (each: string) => each;
const still = (...items: string[]): Row<string>[] =>
  items.map((item) => ({ item, leaving: false }));
const seen = (rows: Row<string>[]) =>
  rows.map((row) => (row.leaving ? `(${row.item})` : row.item)).join(" ");

describe("lo que se acaba de ir de una lista", () => {
  it("se queda en su sitio mientras se pliega", () => {
    expect(seen(withLeavers(still("a", "b", "c"), ["a", "c"], id))).toBe("a (b) c");
    expect(seen(withLeavers(still("a", "b"), ["b"], id))).toBe("(a) b");
    expect(seen(withLeavers(still("a", "b"), ["a"], id))).toBe("a (b)");
    expect(seen(withLeavers(still("a"), [], id))).toBe("(a)");
  });

  it("varios seguidos conservan su orden", () => {
    expect(seen(withLeavers(still("a", "b", "c", "d"), ["d"], id))).toBe(
      "(a) (b) (c) d",
    );
  });

  it("uno que ya se iba sigue yéndose si otro lo sigue", () => {
    const first = withLeavers(still("a", "b", "c"), ["a", "c"], id);
    expect(seen(withLeavers(first, ["a"], id))).toBe("a (b) (c)");
  });

  it("y si vuelve, está una sola vez", () => {
    const first = withLeavers(still("a", "b"), ["a"], id);
    expect(seen(withLeavers(first, ["a", "b"], id))).toBe("a b");
  });

  it("lo que llega nuevo se respeta", () => {
    expect(seen(withLeavers(still("a", "b"), ["n", "a"], id))).toBe("n a (b)");
  });
});
