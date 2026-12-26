import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  keepable,
  MOST_VIEWS,
  markRecapSeen,
  nameWrong,
  parseViews,
  readViews,
  recapSeen,
  type SavedView,
  suggestedName,
  whyNotSave,
  writeViews,
} from "@/reports/savedViews";

const view = (id: string, name: string, search = {}): SavedView => ({
  id,
  name,
  search,
});
const RESTAURANTS = view("1", "Restaurantes, 6 meses", {
  periodo: "6-meses",
  categoria: "restaurants",
});

let held: Map<string, string>;
beforeEach(() => {
  held = new Map();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-03T10:00:00-05:00"));
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => held.get(key) ?? null,
      setItem: (key: string, value: string) => held.set(key, value),
      removeItem: (key: string) => held.delete(key),
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("saved views", () => {
  it("are each person's own on a shared device", () => {
    expect(writeViews("ana", [RESTAURANTS])).toBe(true);
    expect(readViews("ana")).toEqual([RESTAURANTS]);
    expect(readViews("luis")).toEqual([]);

    writeViews("ana", []);
    expect(held.size).toBe(0);
  });

  it("read anything odd as fewer views, never as a broken screen", () => {
    expect(parseViews("no")).toEqual([]);
    expect(parseViews('{"id":"1"}')).toEqual([]);
    expect(
      parseViews(
        JSON.stringify([
          null,
          { id: "1", name: "  ", search: {} },
          { id: "2", name: "Sin búsqueda" },
          { id: "3", name: "Vale", search: { periodo: "siglo", moneda: "COP", x: 1 } },
          { id: "3", name: "Repetida", search: {} },
        ]),
      ),
    ).toEqual([view("3", "Vale", { moneda: "COP" })]);
  });

  it("keep the choice, and neither a day nor anything that is not one", () => {
    expect(
      keepable({
        periodo: "mes",
        dia: "2026-12-02",
        categoria: "fuel",
        total: "9",
      } as object),
    ).toEqual({ periodo: "mes", categoria: "fuel" });
  });

  it("say so when the browser does not keep them", () => {
    vi.stubGlobal("window", {
      get localStorage() {
        throw new Error("private");
      },
    });
    expect(writeViews("ana", [RESTAURANTS])).toBe(false);
    expect(readViews("ana")).toEqual([]);
  });

  it("have a name, and no two the same", () => {
    expect(nameWrong(" ", [])).toBe("Ponle un nombre.");
    expect(nameWrong("a".repeat(41), [])).toBe("Hasta 40 letras.");
    expect(nameWrong("restaurantes, 6 MESES ", [RESTAURANTS])).toMatch(/^Ya tienes/);
    expect(nameWrong("Restaurantes, 6 meses", [RESTAURANTS], "1")).toBeNull();
  });

  it("are not saved twice, nor when there is nothing to save", () => {
    expect(whyNotSave({}, [])).toMatch(/^Cambia el periodo/);
    expect(whyNotSave({ periodo: "mes", dia: "2026-12-02" }, [])).toMatch(/^Cambia/);
    expect(
      whyNotSave({ categoria: "restaurants", periodo: "6-meses" }, [RESTAURANTS]),
    ).toBe("Lo que ves ya está guardado como «Restaurantes, 6 meses».");
    expect(whyNotSave({ periodo: "ano" }, [RESTAURANTS])).toBeNull();
    const full = Array.from({ length: MOST_VIEWS }, (_, at) =>
      view(String(at), `v${at}`, { cuenta: String(at) }),
    );
    expect(whyNotSave({ periodo: "ano" }, full)).toMatch(/^Ya tienes 20/);
  });

  it("suggest the name of what is on screen", () => {
    expect(suggestedName({ periodo: "6-meses" }, { category: "Restaurantes" })).toBe(
      "Restaurantes, 6 meses",
    );
    expect(suggestedName({}, { account: "Ahorros" })).toBe("Ahorros, este mes");
    expect(suggestedName({ periodo: "ano" }, {})).toBe("Este año");
  });
});

describe("the recap that was closed", () => {
  it("stays closed for that person and that month", () => {
    expect(recapSeen("ana", "2026-11")).toBe(false);
    markRecapSeen("ana", "2026-11");
    expect(recapSeen("ana", "2026-11")).toBe(true);
    expect(recapSeen("ana", "2026-12")).toBe(false);
    expect(recapSeen("luis", "2026-11")).toBe(false);
  });
});
