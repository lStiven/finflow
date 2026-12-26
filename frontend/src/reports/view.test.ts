import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  categoryPeriod,
  categorySearch,
  dropOf,
  isInitialView,
  lastView,
  parseCategorySearch,
  parseSearch,
  parseStoredView,
  pickOf,
  rememberView,
  resolveView,
  sameView,
  viewToRestore,
  withChange,
} from "@/reports/view";

const HOLDINGS = {
  net_worth: [{ currency: "COP" }, { currency: "USD" }],
  accounts: [{ id: "acc-1" }],
  categories: ["restaurants", "custom:mascotas"],
};

const bogota = (local: string) => Date.parse(`${local}:00-05:00`) / 1000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(bogota("2026-12-26T18:20") * 1000);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("parseSearch", () => {
  it("keeps what is valid and drops the rest, one value at a time", () => {
    expect(
      parseSearch({
        periodo: "6-meses",
        cuenta: "acc-1",
        moneda: "pesos",
        ocultas: "ingresos,,<script>,ingresos",
        sobra: "x",
      }),
    ).toEqual({ periodo: "6-meses", cuenta: "acc-1", ocultas: "ingresos" });
    expect(parseSearch({ periodo: "siglo", cuenta: 7, moneda: ["COP"] })).toEqual({});
  });

  it("takes a custom period only with two real days in order", () => {
    const custom = (from: unknown, to: unknown) =>
      parseSearch({ periodo: "custom", from, to });

    expect(custom("2026-11-03", "2026-11-09")).toEqual({
      periodo: "custom",
      from: "2026-11-03",
      to: "2026-11-09",
    });
    expect(custom("2026-02-31", "2026-03-09")).toEqual({});
    expect(custom("2026-11-09", "2026-11-03")).toEqual({});
    expect(custom("2026-11-09", undefined)).toEqual({});
  });

  it("leaves no dates behind when the period stops being custom", () => {
    const custom = parseSearch({
      periodo: "custom",
      from: "2026-11-03",
      to: "2026-11-09",
    });

    expect(withChange(custom, { periodo: "ano" })).toEqual({ periodo: "ano" });
  });
});

describe("resolveView", () => {
  it("ignores an account and a currency this person does not have", () => {
    const view = resolveView({ cuenta: "de-otro", moneda: "EUR" }, HOLDINGS);

    expect(view.accountId).toBeUndefined();
    expect(view.currency).toBe("COP");
    expect(resolveView({ cuenta: "acc-1", moneda: "USD" }, HOLDINGS)).toMatchObject({
      accountId: "acc-1",
      currency: "USD",
    });
  });

  it("measures a year against the same days of the last one", () => {
    expect(resolveView({ periodo: "ano" }, HOLDINGS).previous).toEqual({
      from: bogota("2025-01-01T00:00"),
      to: bogota("2025-12-26T19:00"),
    });
  });
});

describe("what a period is measured against", () => {
  const month = (from: string, to: string) => ({ from: bogota(from), to: bogota(to) });

  it("is the month before, or the three before it when that is chosen", () => {
    expect(resolveView({}, HOLDINGS).windows).toEqual([
      month("2026-11-01T00:00", "2026-11-26T19:00"),
    ]);
    expect(resolveView({ comparar: "promedio" }, HOLDINGS).windows).toEqual([
      month("2026-11-01T00:00", "2026-11-26T19:00"),
      month("2026-10-01T00:00", "2026-10-26T19:00"),
      month("2026-09-01T00:00", "2026-09-26T19:00"),
    ]);
  });

  it("follows one stretch by day, and several months by month", () => {
    const of = (search: Parameters<typeof resolveView>[0]) => {
      const { mode, month, running } = resolveView(search, HOLDINGS);
      return { mode, month, running };
    };

    expect(of({})).toEqual({ mode: "run", month: "2026-12", running: true });
    expect(of({ periodo: "mes-pasado" })).toEqual({
      mode: "run",
      month: "2026-11",
      running: false,
    });
    expect(of({ periodo: "3-meses" }).mode).toBe("months");
    expect(of({ periodo: "custom", from: "2026-11-03", to: "2026-11-09" })).toEqual({
      mode: "run",
      month: null,
      running: false,
    });
    expect(of({ periodo: "custom", from: "2026-08-01", to: "2026-11-30" }).mode).toBe(
      "months",
    );
  });
});

describe("what the screen is filtered by", () => {
  it("is read from the address, and what is not one is left out", () => {
    expect(
      parseSearch({
        por: "comercio",
        categoria: "restaurants",
        comercio: "8760c6fd-638b",
        dia: "2026-12-18",
      }),
    ).toEqual({
      por: "comercio",
      categoria: "restaurants",
      comercio: "8760c6fd-638b",
      dia: "2026-12-18",
    });
    expect(
      parseSearch({ por: "hora", categoria: 7, comercio: "../x", dia: "2026-02-30" }),
    ).toEqual({});
  });

  it("ignores a category that does not exist and a day outside the period", () => {
    const view = (search: Parameters<typeof resolveView>[0]) =>
      resolveView(search, HOLDINGS);

    expect(view({ categoria: "custom:mascotas" }).category).toBe("custom:mascotas");
    expect(view({ categoria: "nada" }).category).toBeUndefined();
    expect(view({ dia: "2026-12-26" }).day).toBe("2026-12-26");
    expect(view({ dia: "2026-12-27" }).day).toBeUndefined();
    expect(view({ dia: "2026-11-30" }).day).toBeUndefined();
    expect(view({ dia: "2026-11-30", periodo: "3-meses" }).day).toBe("2026-11-30");
  });

  it("opens the next question when a row is tapped, and goes back when it is lifted", () => {
    const picked = withChange({ cuenta: "acc-1" }, pickOf("categoria", "restaurants"));
    expect(picked).toEqual({
      cuenta: "acc-1",
      categoria: "restaurants",
      por: "comercio",
    });
    const deeper = withChange(picked, pickOf("comercio", "corral"));
    expect(deeper).toMatchObject({ comercio: "corral", por: "dia" });

    expect(withChange(deeper, dropOf("comercio"))).toEqual(picked);
    expect(withChange(picked, dropOf("categoria"))).toEqual({ cuenta: "acc-1" });
  });

  it("is the same view whatever order the address wrote it in", () => {
    expect(
      sameView(
        { por: "comercio", periodo: "mes", categoria: "restaurants" },
        { periodo: "mes", categoria: "restaurants", por: "comercio" },
      ),
    ).toBe(true);
    expect(sameView({ periodo: "mes" }, { periodo: "ano" })).toBe(false);
  });

  it("does not take a day or hidden series to another period", () => {
    expect(
      withChange(
        { dia: "2026-12-18", ocultas: "anterior", categoria: "restaurants" },
        { periodo: "6-meses" },
      ),
    ).toEqual({ periodo: "6-meses", categoria: "restaurants" });
  });
});

describe("one category's report", () => {
  it("opens on the period, account and currency it was opened from", () => {
    expect(
      categorySearch({ periodo: "6-meses", cuenta: "acc-1", moneda: "USD" }, "health"),
    ).toEqual({ c: "health", periodo: "6-meses", cuenta: "acc-1", moneda: "USD" });
    expect(categorySearch({ ocultas: "ingresos" }, "health")).toEqual({ c: "health" });
    expect(categorySearch({ periodo: "mes-pasado" }, "health")).toEqual({
      c: "health",
      mes: "2026-11",
    });
  });

  it("reads one month by name, and never one that has not come", () => {
    expect(categoryPeriod({ mes: "2026-10" })).toEqual({
      month: "2026-10",
      range: { from: bogota("2026-10-01T00:00"), to: bogota("2026-11-01T00:00") },
    });
    expect(categoryPeriod({ mes: "2027-03" }).month).toBe("2026-12");
    expect(categoryPeriod(parseCategorySearch({ mes: "2026-13" })).month).toBe(
      "2026-12",
    );
  });

  it("covers several months when that is what was open", () => {
    expect(categoryPeriod({ periodo: "3-meses" })).toEqual({
      month: null,
      range: { from: bogota("2026-10-01T00:00"), to: bogota("2026-12-26T19:00") },
    });
  });
});

describe("which view opens", () => {
  const saved = parseSearch({ periodo: "6-meses" });

  it("puts a link first, then the last view, then the initial one", () => {
    const arriving = true;

    expect(viewToRestore({ search: { cuenta: "a" }, saved, arriving })).toBeNull();
    // «Este mes» said out loud is a choice, not an absence of one.
    expect(viewToRestore({ search: { periodo: "mes" }, saved, arriving })).toBeNull();
    expect(viewToRestore({ search: {}, saved, arriving })).toEqual(saved);
    expect(viewToRestore({ search: {}, saved: null, arriving })).toBeNull();
  });

  it("does not put it back over «Atrás» or «Volver a este mes»", () => {
    expect(viewToRestore({ search: {}, saved, arriving: false })).toBeNull();
  });
});

describe("the last view", () => {
  function storage() {
    const held = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => held.get(key) ?? null,
        setItem: (key: string, value: string) => held.set(key, value),
        removeItem: (key: string) => held.delete(key),
      },
    });
    return held;
  }

  it("is remembered, except for the day", () => {
    storage();
    rememberView("ana", { categoria: "restaurants", dia: "2026-12-18" });
    expect(lastView("ana")).toEqual({ categoria: "restaurants" });
    rememberView("ana", { dia: "2026-12-18" });
    expect(lastView("ana")).toBeNull();
  });

  it("belongs to one person: two on the same device never share it", () => {
    storage();
    rememberView("ana", { periodo: "6-meses", cuenta: "acc-1" });
    rememberView("luis", { periodo: "ano" });

    expect(lastView("ana")).toEqual({ periodo: "6-meses", cuenta: "acc-1" });
    expect(lastView("luis")).toEqual({ periodo: "ano" });
    expect(lastView("otra")).toBeNull();
  });

  it("keeps the period's name and not its days, so it moves with the calendar", () => {
    const held = storage();
    rememberView("ana", { periodo: "mes-pasado" });

    expect([...held.values()]).toEqual(['{"periodo":"mes-pasado"}']);
    vi.setSystemTime(bogota("2027-01-10T09:00") * 1000);
    const view = resolveView(lastView("ana") ?? {}, HOLDINGS);
    expect(view.range.from).toBe(bogota("2026-12-01T00:00"));
  });

  it("is forgotten when somebody goes back to the initial view", () => {
    const held = storage();
    rememberView("ana", { periodo: "6-meses" });
    rememberView("ana", { periodo: "mes" });

    expect(held.size).toBe(0);
    expect(isInitialView({ ocultas: "ingresos" })).toBe(false);
  });

  it("survives a store that holds nonsense, or that throws", () => {
    expect(parseStoredView("{")).toBeNull();
    expect(parseStoredView("[1]")).toBeNull();
    expect(parseStoredView('{"periodo":"siglo"}')).toBeNull();

    vi.stubGlobal("window", {
      get localStorage() {
        throw new Error("private");
      },
    });
    expect(lastView("ana")).toBeNull();
    expect(() => rememberView("ana", { periodo: "ano" })).not.toThrow();
  });
});
