import { describe, expect, it } from "vitest";
import { whyEmpty } from "@/merchants/queue";

describe("por qué la lista quedó vacía", () => {
  it("solo está todo revisado si no falta ninguno", () => {
    expect(whyEmpty({ inQueue: true, left: 0, total: 0 })).toBe("reviewed");
  });

  it("vaciar la página dos no es haber terminado", () => {
    expect(whyEmpty({ inQueue: true, left: 25, total: 25 })).toBe("page");
  });

  it("buscar algo que no está en la cola tampoco", () => {
    expect(whyEmpty({ inQueue: true, left: 3, total: 0 })).toBe("filters");
  });

  it("fuera de la cola nunca se habla de revisar", () => {
    expect(whyEmpty({ inQueue: false, left: 0, total: 0 })).toBe("filters");
  });
});
