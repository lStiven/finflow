import { describe, expect, it } from "vitest";
import type { Transaction } from "@/api/queries";
import { counterpartyRow } from "@/movements/naming";

const merchant = (display_name: string) =>
  ({ display_name }) as NonNullable<Transaction["merchant"]>;
const leg = (external: boolean) =>
  ({ external }) as NonNullable<Transaction["transfer"]>;

describe("la contraparte de un movimiento", () => {
  it("sobra si el comercio ya se llama igual, con otras mayúsculas o tildes", () => {
    expect(
      counterpartyRow({
        transfer: null,
        merchant: merchant("Café Quindío"),
        counterparty: "CAFE  QUINDIO",
      }),
    ).toBeNull();
  });

  it("se dice si el banco escribió otra cosa, o si no hay comercio", () => {
    expect(
      counterpartyRow({
        transfer: null,
        merchant: merchant("Terpel"),
        counterparty: "ESTACION TERPEL 127",
      }),
    ).toEqual({ label: "Contraparte", text: "ESTACION TERPEL 127" });
    expect(
      counterpartyRow({ transfer: null, merchant: null, counterparty: "Doña Rosa" }),
    ).toEqual({ label: "Contraparte", text: "Doña Rosa" });
  });

  it("en un traslado solo se dice el lado que no está aquí", () => {
    const text = { merchant: null, counterparty: "Nequi" };
    expect(counterpartyRow({ ...text, transfer: leg(true) })?.label).toBe("Otro lado");
    expect(counterpartyRow({ ...text, transfer: leg(false) })).toBeNull();
  });
});
