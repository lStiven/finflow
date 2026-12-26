import { describe, expect, it } from "vitest";
import { entrance } from "@/navigation/entrance";

describe("how a screen comes in", () => {
  it("rises between sections, however deep each one is", () => {
    expect(entrance("/", "/cuentas")).toBe("rise");
    expect(entrance("/transacciones/abc", "/comercios/def")).toBe("rise");
    expect(entrance("/cuentas/nueva", "/")).toBe("rise");
  });

  it("goes forward into a detail and back out of it", () => {
    expect(entrance("/transacciones", "/transacciones/abc")).toBe("step-in-forward");
    expect(entrance("/transacciones/abc", "/transacciones")).toBe("step-in-back");
    expect(entrance("/cuentas/", "/cuentas/abc/financiacion")).toBe("step-in-forward");
  });

  it("claims no direction between two details", () => {
    expect(entrance("/comercios/abc", "/comercios/def")).toBe("rise");
  });
});
