import { describe, expect, it } from "vitest";
import { withoutErased } from "@/movements/erased";

describe("quitar lo borrado de lo ya leído", () => {
  const page = { limit: 25, total: 40, transactions: [{ id: "a" }, { id: "b" }] };

  it("la fila sale de la página y de la cuenta", () => {
    expect(withoutErased(page, ["a"])).toEqual({
      limit: 25,
      total: 39,
      transactions: [{ id: "b" }],
    });
  });

  it("las dos mitades de un traslado salen juntas", () => {
    expect(withoutErased(page, ["a", "b"]).total).toBe(38);
  });

  it("una página que no la tenía, o algo que no es una página, queda igual", () => {
    const detail = { id: "a", amount: "1000" };

    expect(withoutErased(page, ["z"])).toBe(page);
    expect(withoutErased(detail, ["a"])).toBe(detail);
    expect(withoutErased(undefined, ["a"])).toBeUndefined();
  });
});
