import { describe, expect, it } from "vitest";
import {
  averageMonth,
  categoryStats,
  dearestMonth,
  type MonthFigure,
} from "@/reports/category";

const month = (key: string, outgoing: string, partial = false): MonthFigure => ({
  key,
  outgoing,
  partial,
});

describe("una categoría, mes a mes", () => {
  it("compara el mes elegido con el anterior", () => {
    const stats = categoryStats([
      month("2026-09", "200000"),
      month("2026-10", "300000"),
    ]);

    expect(stats.total).toBe("300000");
    expect(stats.previous).toBe("200000");
  });

  it("promedia desde el primer mes con gasto, no desde antes de usar la app", () => {
    // Abril a junio en cero son meses sin Finflow, no meses sin mercado.
    const stats = categoryStats([
      month("2026-05", "0"),
      month("2026-06", "0"),
      month("2026-07", "300000"),
      month("2026-08", "0"),
      month("2026-09", "300000"),
      month("2026-10", "400000", true),
    ]);

    // Julio, agosto y septiembre: un mes en cero dentro del rango sí cuenta.
    expect(stats.averagedOver).toBe(3);
    expect(stats.average).toBe("200000.00");
  });

  it("sin meses previos con gasto, no inventa un promedio", () => {
    const stats = categoryStats([month("2026-09", "0"), month("2026-10", "50000")]);

    expect(stats.average).toBeNull();
    expect(stats.averagedOver).toBe(0);
    expect(stats.previous).toBe("0");
  });

  it("deja fuera del promedio el mes que se está mirando", () => {
    // La línea de la gráfica es esta misma cifra: con el mes en curso dentro,
    // la tarjeta decía 284.800 y la gráfica 306.333.
    const stats = categoryStats([
      month("2026-09", "100000"),
      month("2026-10", "200000"),
      month("2026-11", "900000", true),
    ]);

    expect(stats.average).toBe("150000.00");
    expect(stats.averagedOver).toBe(2);
  });

  it("dice cuál mes costó más, y calla si ninguno costó", () => {
    const run = [
      month("2026-09", "100000"),
      month("2026-10", "300000"),
      month("2026-11", "0"),
    ];

    expect(dearestMonth(run)?.key).toBe("2026-10");
    expect(dearestMonth([month("2026-11", "0")])).toBeNull();
    // Un mes en cero después del primero con gasto sí es un mes.
    expect(averageMonth(run)).toEqual({ average: "133333.33", averagedOver: 3 });
  });
});
