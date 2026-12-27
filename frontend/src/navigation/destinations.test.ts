import { describe, expect, it } from "vitest";
import {
  BAR,
  BAR_SIZE,
  barCell,
  DESTINATIONS,
  inSheet,
  OVERFLOW,
  railRow,
} from "./destinations";

describe("las secciones del teléfono", () => {
  it("reparte todas las secciones entre la barra y la hoja", () => {
    expect([...BAR, ...OVERFLOW]).toEqual(DESTINATIONS);
  });

  it("no deja ninguna sección fuera de las dos", () => {
    // The regression this file exists for: a destination in neither list is a
    // screen that works and that nobody with a phone can open.
    const reachable = new Set([...BAR, ...OVERFLOW].map((d) => d.label));
    for (const destination of DESTINATIONS) {
      expect(reachable.has(destination.label)).toBe(true);
    }
  });

  it("no mete más entradas en la barra de las que caben", () => {
    expect(BAR.length).toBe(BAR_SIZE);
    expect(BAR_SIZE).toBeLessThanOrEqual(3);
  });

  it("cada entrada lleva a una pantalla que existe", () => {
    // Sin entradas «próximamente»: un botón deshabilitado en la navegación
    // ocupa un sitio y no lleva a ningún lado.
    for (const destination of DESTINATIONS) {
      expect(destination.to).toBeTruthy();
    }
  });

  it("deja Configuración junto a la cuenta, no entre las secciones", () => {
    expect(DESTINATIONS.map((d) => d.label)).not.toContain("Configuración");
  });

  it("deja Facturas al alcance", () => {
    const facturas = DESTINATIONS.find((d) => d.label === "Facturas");
    expect(facturas?.to).toBe("/facturas");
  });

  it("deja Presupuestos al alcance", () => {
    const presupuestos = DESTINATIONS.find((d) => d.label === "Presupuestos");
    expect(presupuestos?.to).toBe("/presupuestos");
  });

  it("deja Reportes y Comercios al alcance", () => {
    const labels = [...BAR, ...OVERFLOW].map((d) => d.label);
    expect(labels).toContain("Reportes");
    expect(labels).toContain("Comercios");
  });
});

describe("dónde estoy, según la barra", () => {
  it("da por suya cada sección que la barra no muestra", () => {
    for (const destination of OVERFLOW) {
      expect(inSheet(destination.to)).toBe(true);
    }
  });

  it("da por suyas la cuenta, su configuración y las guías", () => {
    expect(inSheet("/perfil")).toBe(true);
    expect(inSheet("/configuracion")).toBe(true);
    expect(inSheet("/guias")).toBe(true);
    expect(inSheet("/conectar")).toBe(true);
  });

  it("no reclama lo que la barra sí muestra", () => {
    // Si «Más» se encendiera aquí, dos entradas dirían a la vez que son la
    // pantalla actual, que es la misma confusión que no encender ninguna.
    for (const destination of BAR) {
      expect(inSheet(destination.to)).toBe(false);
    }
  });

  it("cuenta la pantalla de un comercio como estar en Comercios", () => {
    expect(inSheet("/comercios/abc-123")).toBe(true);
  });

  it("no confunde una ruta que solo empieza igual", () => {
    expect(inSheet("/comercios-de-alguien")).toBe(false);
  });
});

describe("la única marca de dónde estoy", () => {
  it("sigue a una sección dentro de sus detalles", () => {
    expect(railRow("/", false)).toBe(0);
    expect(railRow("/cuentas/nueva", false)).toBe(2);
    expect(barCell("/transacciones/abc")).toBe(1);
  });

  it("cae en «Más» para todo lo que la barra no muestra", () => {
    for (const { to } of OVERFLOW) expect(barCell(to)).toBe(BAR_SIZE);
    expect(barCell("/perfil")).toBe(BAR_SIZE);
    expect(barCell("/configuracion")).toBe(BAR_SIZE);
  });

  it("enciende la entrada de la guía solo por lo que dice llamarse", () => {
    const guide = DESTINATIONS.length;
    expect(railRow("/guias/avisos", false)).toBe(guide);
    expect(railRow("/conectar", false)).toBe(guide);
    expect(railRow("/conectar", true)).toBe(guide);
    expect(railRow("/guias", true)).toBe(-1);
  });

  it("no marca nada donde el panel no tiene fila", () => {
    expect(railRow("/perfil", false)).toBe(-1);
    expect(railRow("/configuracion", false)).toBe(-1);
    expect(railRow("/cuentas-de-alguien", false)).toBe(-1);
  });
});
