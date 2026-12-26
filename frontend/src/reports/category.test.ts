import { describe, expect, it } from "vitest";
import type { Summary } from "@/api/queries";
import { monthRange } from "@/lib/dates";
import {
  averageMonth,
  categoryStats,
  dearestMonth,
  type MonthFigure,
  monthsInside,
  wholeMonthsIn,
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

describe("un periodo que no son meses enteros", () => {
  const range = {
    from: (monthRange("2026-10")?.from ?? 0) + 24 * 86_400,
    to: (monthRange("2026-11")?.from ?? 0) + 15 * 86_400,
  };

  it("no promedia medio octubre como si fuera un octubre", () => {
    const months = [month("2026-10", "900000"), month("2026-11", "50000")];
    expect(wholeMonthsIn(months, range, "2026-12")).toEqual([]);
    expect(
      wholeMonthsIn(
        months,
        { from: range.from, to: monthRange("2026-11")?.to ?? 0 },
        "2026-12",
      ).map(({ key }) => key),
    ).toEqual(["2026-11"]);
  });

  it("no cuenta el mes en curso como cerrado", () => {
    const whole = monthRange("2026-11") ?? { from: 0, to: 0 };
    expect(wholeMonthsIn([month("2026-11", "1")], whole, "2026-11")).toEqual([]);
  });

  it("el mes más caro sale de los días del periodo, en su moneda", () => {
    const inside = {
      groups: [
        { key: "2026-11", totals: [{ currency: "COP", outgoing: "30000" }] },
        {
          key: "2026-10",
          totals: [
            { currency: "USD", outgoing: "900000" },
            { currency: "COP", outgoing: "20000" },
          ],
        },
      ],
    } as unknown as Summary;
    expect(dearestMonth(monthsInside(inside, "COP"))?.key).toBe("2026-11");
  });
});
