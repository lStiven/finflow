import { describe, expect, it } from "vitest";
import { forgetPerson } from "@/auth/forget";

const ANA = "11111111-1111-4111-8111-111111111111";
const BRUNO = "22222222-2222-4222-8222-222222222222";

function storage(...keys: string[]): Storage {
  const held = new Map(keys.map((key) => [key, "x"]));
  return {
    get length() {
      return held.size;
    },
    key: (at) => [...held.keys()][at] ?? null,
    getItem: (key) => held.get(key) ?? null,
    setItem: (key, value) => void held.set(key, value),
    removeItem: (key) => void held.delete(key),
    clear: () => held.clear(),
  };
}

const left = (from: Storage) =>
  Array.from({ length: from.length }, (_, at) => from.key(at));

describe("forgetPerson", () => {
  it("se lleva todo lo de esa persona, de los dos almacenes", () => {
    const local = storage(
      `finflow.reports.${ANA}`,
      `finflow.report-views.${ANA}`,
      `finflow.alerts.seen.${ANA}`,
      `finflow.algo-nuevo.${ANA}`,
    );
    const session = storage(`finflow.help-rang.${ANA}`);

    forgetPerson(ANA, [local, session]);

    expect(left(local)).toEqual([]);
    expect(left(session)).toEqual([]);
  });

  it("no toca lo de otra persona ni lo que no es de Finflow", () => {
    const others = [
      `finflow.reports.${BRUNO}`,
      "finflow.session",
      `otra-app.${ANA}`,
      "tema",
    ];
    const local = storage(...others, `finflow.reports.${ANA}`);

    forgetPerson(ANA, [local]);

    expect(left(local)).toEqual(others);
  });
});
