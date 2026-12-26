import { describe, expect, it } from "vitest";
import { type Turn, turned } from "@/movements/turn";

const first: Turn = { filters: "a", page: 1, count: 0, from: "" };

describe("pasar de página", () => {
  it("la siguiente entra por delante y la anterior por detrás", () => {
    const second = turned(first, "a", 2);
    expect(second).toEqual({ filters: "a", page: 2, count: 1, from: "forward" });
    expect(turned(second, "a", 1)).toMatchObject({ count: 2, from: "back" });
  });

  it("filtrar desde la página tres no es volver atrás", () => {
    const third = turned(first, "a", 3);
    expect(turned(third, "b", 1)).toEqual({
      filters: "b",
      page: 1,
      count: third.count,
      from: "",
    });
  });

  it("sin cambios es la misma, para no volver a pintar", () => {
    expect(turned(first, "a", 1)).toBe(first);
  });
});
