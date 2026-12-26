/**
 * Lo que la pantalla de presupuestos no puede equivocarse sola.
 *
 * Nada de aquí decide si un tope se pasó — eso lo decide el servidor y llega
 * en `state`. Lo que se comprueba es la geometría de la barra, la copia de
 * cada fila y, sobre todo, el paso de mes: un mes construido con `Date` y
 * sumado desde el 31 se salta octubre, y una barra de meses que se salta uno
 * es una barra a la que no se puede volver.
 */

import { describe, expect, it } from "vitest";
import type { BudgetProgress, BudgetTotal } from "@/api/queries";
import {
  allCaps,
  byUrgency,
  captionOf,
  hasCaps,
  isNarrowed,
  leftOf,
  monthLabel,
  movementsSearch,
  overBy,
  percentUsed,
  scopeLabel,
  shiftMonth,
  statusLine,
  tallyLine,
  tallyOf,
  usedShare,
  warningMark,
  worstOf,
} from "@/budgets/progress";

function budget(overrides: Partial<BudgetProgress> = {}): BudgetProgress {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    name: "Restaurantes",
    icon: "",
    scope: {
      categories: ["restaurants"],
      accounts: [],
      total: false,
      every_account: true,
    },
    currency: "COP",
    limit: "600000",
    spent: "150000",
    remaining: "450000",
    warn_at: 80,
    state: "ok",
    month: null,
    recurring: true,
    retired: false,
    missing: [],
    ...overrides,
  };
}

function total(overrides: Partial<BudgetTotal> = {}): BudgetTotal {
  return {
    currency: "COP",
    limit: "1000000",
    spent: "400000",
    remaining: "600000",
    ok: 3,
    warning: 1,
    over: 0,
    ...overrides,
  };
}

describe("la barra", () => {
  it("se llena con lo gastado sobre el tope", () => {
    expect(usedShare(budget({ limit: "600000", spent: "150000" }))).toBeCloseTo(0.25);
  });

  it("no se desborda cuando ya se pasó el tope", () => {
    expect(usedShare(budget({ limit: "100000", spent: "160000" }))).toBe(1);
  });

  it("está vacía sin gasto", () => {
    expect(usedShare(budget({ spent: "0" }))).toBe(0);
  });

  it("se da por llena si el tope llegara en cero", () => {
    // El dominio lo rechaza, así que esto no debería poder pasar; una división
    // por cero dibujada como NaN sí sería un ancho que el navegador ignora.
    expect(usedShare(budget({ limit: "0", spent: "10" }))).toBe(1);
  });

  it("marca dónde eligió el dueño que se ponga ámbar", () => {
    expect(warningMark(budget({ warn_at: 80 }))).toBeCloseTo(0.8);
    expect(warningMark(budget({ warn_at: 50 }))).toBeCloseTo(0.5);
  });
});

describe("lo que queda", () => {
  it("es lo que falta mientras falte algo", () => {
    expect(leftOf(budget({ remaining: "450000" }))).toBe("450000");
    expect(overBy(budget({ remaining: "450000" }))).toBeNull();
  });

  it("deja de decirse cuando ya no queda nada", () => {
    expect(leftOf(budget({ remaining: "0" }))).toBeNull();
  });

  it("pasado el tope se dice por cuánto, en positivo", () => {
    expect(overBy(budget({ remaining: "-140000" }))).toBe("140000");
    expect(leftOf(budget({ remaining: "-140000" }))).toBeNull();
  });
});

describe("la copia", () => {
  it("informa y no regaña al pasarse", () => {
    expect(captionOf(budget({ state: "over", limit: "100000", spent: "160000" }))).toBe(
      "Te pasaste del tope",
    );
  });

  it("dice por dónde va cuando está en ámbar", () => {
    expect(
      captionOf(budget({ state: "warning", limit: "600000", spent: "480000" })),
    ).toBe("Vas por el 80%");
  });

  it("dice lo que queda cuando está en verde", () => {
    expect(captionOf(budget({ state: "ok", limit: "600000", spent: "150000" }))).toBe(
      "Te queda el 75%",
    );
  });

  it("redondea el porcentaje a un entero", () => {
    expect(percentUsed(budget({ limit: "600000", spent: "200000" }))).toBe(33);
  });
});

describe("el resumen del tablero", () => {
  it("cuenta cuántos topes van bien de cuántos hay", () => {
    expect(tallyOf(total({ ok: 3, warning: 1, over: 1 }))).toEqual({ ok: 3, total: 5 });
  });

  it("reporta lo peor y no la mayoría", () => {
    // Un resumen que dijera «todo bien» con una categoría cien mil pesos por
    // encima es justo lo que esta tarjeta existe para no hacer.
    expect(worstOf(total({ ok: 9, warning: 0, over: 1 }))).toBe("over");
    expect(worstOf(total({ ok: 9, warning: 1, over: 0 }))).toBe("warning");
    expect(worstOf(total({ ok: 9, warning: 0, over: 0 }))).toBe("ok");
  });

  it("en Resumen se cuentan todos, sin sumar su plata", () => {
    const caps = allCaps([
      total({ ok: 1, warning: 0, over: 2 }),
      total({ currency: "USD", ok: 1, warning: 1, over: 0 }),
    ]);

    expect(caps).toEqual(["ok", "ok", "warning", "over", "over"]);
    expect(tallyLine(caps)).toBe("2 de 5 en verde · 1 a punto de pasarse · 2 pasados");
    expect(tallyLine(["ok"])).toBe("1 de 1 en verde");
  });

  it("sin ningún tope no hay tarjeta", () => {
    expect(hasCaps([])).toBe(false);
    expect(hasCaps([total()])).toBe(true);
  });
});

describe("el mes", () => {
  it("se lee en español con su año", () => {
    expect(monthLabel("2026-09")).toBe("septiembre de 2026");
  });

  it("no se rompe con una clave que no es un mes", () => {
    expect(monthLabel("vaya")).toBe("vaya");
  });

  it("avanza y retrocede un mes", () => {
    expect(shiftMonth("2026-09", 1)).toBe("2026-10");
    expect(shiftMonth("2026-09", -1)).toBe("2026-08");
  });

  it("cruza el fin de año en los dos sentidos", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });

  it("no se salta un mes corto", () => {
    // Un `Date` del 31 sumado un mes cae en el mes siguiente al siguiente.
    expect(shiftMonth("2026-01", 1)).toBe("2026-02");
    expect(shiftMonth("2026-03", -1)).toBe("2026-02");
  });

  it("escribe el mes siempre con dos dígitos", () => {
    expect(shiftMonth("2026-08", 1)).toBe("2026-09");
    expect(shiftMonth("2025-12", 1)).toBe("2026-01");
  });
});

describe("lo que un tope vigila", () => {
  const labels = { restaurants: "Restaurantes", bars: "Bares" };

  it("sin categorías dice que vigila todo el mes", () => {
    const scope = {
      categories: [],
      accounts: [],
      total: true,
      every_account: true,
    };

    expect(scopeLabel(scope, labels)).toBe("Todo el mes");
  });

  it("nunca devuelve una cadena vacía", () => {
    const scope = {
      categories: [],
      accounts: [],
      total: true,
      every_account: true,
    };

    expect(scopeLabel(scope, {})).not.toBe("");
  });

  it("junta varias categorías con sus nombres", () => {
    const scope = {
      categories: ["restaurants", "bars"],
      accounts: [],
      total: false,
      every_account: true,
    };

    expect(scopeLabel(scope, labels)).toBe("Restaurantes · Bares");
  });

  it("una categoría sin nombre cae en su propio valor en vez de desaparecer", () => {
    const scope = {
      categories: ["restaurants", "custom:gatos"],
      accounts: [],
      total: false,
      every_account: true,
    };

    expect(scopeLabel(scope, labels)).toBe("Restaurantes · custom:gatos");
  });

  it("sabe cuándo está limitado a unas cuentas", () => {
    expect(
      isNarrowed({
        categories: [],
        accounts: ["22222222-2222-2222-2222-222222222222"],
        total: true,
        every_account: false,
      }),
    ).toBe(true);
    expect(
      isNarrowed({
        categories: [],
        accounts: [],
        total: true,
        every_account: true,
      }),
    ).toBe(false);
  });
});

describe("the movements behind a budget", () => {
  const OCTOBER = {
    direction: "outgoing",
    transfers: "exclude",
    from: "2026-10-01",
    to: "2026-10-31",
  };

  it("lists the month's spending in its one category", () => {
    expect(movementsSearch(budget(), "2026-10")).toEqual({
      ...OCTOBER,
      category: "restaurants",
    });
  });

  it("lists every category for a budget over the whole month", () => {
    const whole = budget({
      scope: { categories: [], accounts: [], total: true, every_account: true },
    });

    expect(movementsSearch(whole, "2026-10")).toEqual(OCTOBER);
  });

  it("narrows to the one account a budget watches", () => {
    const card = budget({
      scope: {
        categories: [],
        accounts: ["acc-1"],
        total: true,
        every_account: false,
      },
    });

    expect(movementsSearch(card, "2026-10")).toEqual({ ...OCTOBER, account: "acc-1" });
  });

  /* The list filters one category at a time: its rows could not add up. */
  it("offers no list for several categories or several accounts", () => {
    const many = budget({
      scope: {
        categories: ["restaurants", "bars"],
        accounts: [],
        total: false,
        every_account: true,
      },
    });
    const twoCards = budget({
      scope: {
        categories: [],
        accounts: ["acc-1", "acc-2"],
        total: true,
        every_account: false,
      },
    });

    expect(movementsSearch(many, "2026-10")).toBeNull();
    expect(movementsSearch(twoCards, "2026-10")).toBeNull();
  });

  it("offers none for a budget whose categories are gone", () => {
    expect(movementsSearch(budget({ retired: true }), "2026-10")).toBeNull();
  });
});

/** `Intl` separates the sign with a non-breaking space. */
const plain = (text: string) => text.replace(/\s/g, " ");

describe("la línea bajo la barra", () => {
  it("en verde dice solo la plata que queda", () => {
    expect(plain(statusLine(budget({ remaining: "450000" })))).toBe("Quedan $ 450.000");
  });

  it("cerca del tope dice por dónde va y cuánto queda", () => {
    expect(
      plain(
        statusLine(budget({ state: "warning", spent: "510000", remaining: "90000" })),
      ),
    ).toBe("Vas por el 85% · quedan $ 90.000");
  });

  it("pasado, dice por cuánto", () => {
    expect(
      plain(
        statusLine(budget({ state: "over", spent: "640000", remaining: "-40000" })),
      ),
    ).toBe("Te pasaste del tope por $ 40.000");
  });

  it("justo en el tope no inventa margen", () => {
    expect(
      plain(statusLine(budget({ state: "warning", spent: "600000", remaining: "0" }))),
    ).toBe("Vas por el 100% · no queda nada del tope");
  });
});

describe("el orden de los topes", () => {
  it("primero lo que necesita una mirada", () => {
    const rows = [
      budget({ id: "bien", spent: "100000" }),
      budget({ id: "retirado", state: "over", retired: true }),
      budget({ id: "cerca", state: "warning", spent: "500000" }),
      budget({ id: "casi", spent: "450000" }),
      budget({ id: "pasado", state: "over", spent: "700000" }),
    ];

    expect(byUrgency(rows).map((each) => each.id)).toEqual([
      "pasado",
      "cerca",
      "casi",
      "bien",
      "retirado",
    ]);
  });

  it("no toca la lista que recibe", () => {
    const rows = [budget({ id: "a" }), budget({ id: "b", state: "over" })];
    byUrgency(rows);
    expect(rows.map((each) => each.id)).toEqual(["a", "b"]);
  });
});
