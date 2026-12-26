import { describe, expect, it } from "vitest";
import type { Bill, BillOccurrence, BillTotal } from "@/api/queries";
import {
  billState,
  chargedAmount,
  chargeLabel,
  chargeVerbs,
  countsTowardsSpending,
  daysUntil,
  doneHow,
  dueLabel,
  editAmount,
  formatAmountInput,
  groupByDay,
  initialOf,
  isMatched,
  isSettled,
  monthReading,
  parseAmount,
  paymentMode,
  pendingHint,
  settledShare,
  singleTotal,
  splitMonth,
  typeAmount,
  whenLabel,
} from "@/bills/schedule";

function bill(overrides: Partial<Bill> = {}): Bill {
  return {
    id: "b1",
    name: "Gimnasio",
    amount: "120000",
    currency: "COP",
    cadence: "monthly",
    starts_on: "2026-09-04",
    direction: "outgoing",
    account_id: null,
    category: null,
    variable_amount: false,
    merchant_id: null,
    reported_by_bank: false,
    status: "active",
    autopay: false,
    autopay_from: null,
    frozen: false,
    next_occurrence: null,
    ...overrides,
  };
}

function occurrence(overrides: Partial<BillOccurrence> = {}): BillOccurrence {
  return {
    bill_id: "b1",
    due_on: "2026-09-04",
    amount: "120000",
    currency: "COP",
    direction: "outgoing",
    state: "expected",
    ...overrides,
  };
}

describe("qué dice una factura de sí misma", () => {
  it("una pausada no está atrasada, está parada", () => {
    // The order is the rule: a paused bill predicts nothing, so calling it
    // overdue would be a charge nobody is expecting.
    const paused = bill({
      status: "paused",
      next_occurrence: occurrence({ state: "overdue" }),
    });

    expect(billState(paused)).toBe("paused");
  });

  it("una congelada tampoco está atrasada", () => {
    const frozen = bill({
      frozen: true,
      next_occurrence: occurrence({ state: "overdue" }),
    });

    expect(billState(frozen)).toBe("frozen");
  });

  it("una cuyo cobro ya pasó su fecha lo dice", () => {
    expect(billState(bill({ next_occurrence: occurrence({ state: "overdue" }) }))).toBe(
      "overdue",
    );
  });

  it("una normal no dice nada", () => {
    expect(billState(bill())).toBe("active");
  });
});

describe("qué entra en el total del mes", () => {
  it("un ingreso declarado no se resta del gasto", () => {
    // A salary is a real recurring series and the next deliverable wants it.
    // Netting it here would report a month costing less than it costs.
    expect(countsTowardsSpending(bill({ direction: "incoming" }))).toBe(false);
  });

  it("una pausada no suma", () => {
    expect(countsTowardsSpending(bill({ status: "paused" }))).toBe(false);
  });

  it("una activa que sale sí", () => {
    expect(countsTowardsSpending(bill())).toBe(true);
  });
});

describe("las dos cifras", () => {
  const cop: BillTotal = {
    currency: "COP",
    expected: "850000",
    outstanding: "310000",
  };
  const usd: BillTotal = { currency: "USD", expected: "15", outstanding: "15" };

  it("con una sola moneda hay titular", () => {
    expect(singleTotal([cop])).toBe(cop);
  });

  it("con dos no lo hay: sumarlas necesitaría una tasa que no tenemos", () => {
    expect(singleTotal([cop, usd])).toBeNull();
  });

  it("sin facturas tampoco", () => {
    expect(singleTotal([])).toBeNull();
  });
});

describe("agrupar por día", () => {
  it("junta los cobros del mismo día sin reordenar", () => {
    const groups = groupByDay([
      occurrence({ due_on: "2026-09-01", bill_id: "a" }),
      occurrence({ due_on: "2026-09-04", bill_id: "b" }),
      occurrence({ due_on: "2026-09-04", bill_id: "c" }),
    ]);

    expect(groups.map((g) => g.day)).toEqual(["2026-09-01", "2026-09-04"]);
    expect(groups[1]?.occurrences).toHaveLength(2);
  });

  it("sin cobros no hay grupos", () => {
    expect(groupByDay([])).toEqual([]);
  });
});

describe("el monto tal como se teclea", () => {
  it("quita los puntos de miles", () => {
    expect(parseAmount("120.000")).toBe("120000");
  });

  it("entiende la coma como decimal", () => {
    expect(parseAmount("120.000,50")).toBe("120000.50");
  });

  it("rechaza el cero: una factura de nada es un error o un recordatorio vacío", () => {
    expect(parseAmount("0")).toBeNull();
  });

  it("rechaza lo que no es un número", () => {
    expect(parseAmount("como veinte mil")).toBeNull();
    expect(parseAmount("")).toBeNull();
  });

  it("da la vuelta para volver al campo", () => {
    expect(formatAmountInput("120000")).toBe("120.000");
    expect(formatAmountInput("120000.50")).toBe("120.000,50");
    // Cents the server sends as `.00` are noise in pesos.
    expect(formatAmountInput("120000.00")).toBe("120.000");
  });
});

describe("cuándo cae el próximo cobro", () => {
  it("cuenta días de calendario, no instantes", () => {
    // A `Date` built from one of these and read back in another zone is how a
    // charge due on the 1st starts showing up on the 31st.
    expect(daysUntil("2026-10-01", "2026-09-28")).toBe(3);
    expect(daysUntil("2026-09-28", "2026-10-01")).toBe(-3);
  });

  it("cruza el cambio de mes sin equivocarse", () => {
    expect(daysUntil("2026-03-01", "2026-02-28")).toBe(1);
  });

  it("dice hoy, mañana y ayer por su nombre", () => {
    expect(whenLabel("2026-09-14", "2026-09-14")).toBe("hoy");
    expect(whenLabel("2026-09-15", "2026-09-14")).toBe("mañana");
    expect(whenLabel("2026-09-13", "2026-09-14")).toBe("ayer");
  });

  it("y el resto en días", () => {
    expect(whenLabel("2026-09-18", "2026-09-14")).toBe("en 4 días");
    expect(whenLabel("2026-09-04", "2026-09-14")).toBe("hace 10 días");
  });
});

describe("la barra del mes", () => {
  it("llena lo que ya se pagó, no lo que ya venció", () => {
    // 850.000 comprometidos, 310.000 sin pagar → 63,5 % confirmado. Antes esto
    // medía días pasados, que es algo sobre lo que nadie puede actuar.
    expect(settledShare("850000", "310000")).toBeCloseTo(0.635, 3);
  });

  it("vacía cuando no se ha confirmado nada, aunque el mes se acabe", () => {
    expect(settledShare("850000", "850000")).toBe(0);
  });

  it("no divide por cero cuando no hay nada comprometido", () => {
    expect(settledShare("0", "0")).toBe(0);
  });

  it("se queda entre 0 y 1 aunque los números no cuadren", () => {
    expect(settledShare("100", "500")).toBe(0);
    expect(settledShare("100", "-500")).toBe(1);
  });
});

describe("responder por un cobro", () => {
  it("pagado y saltado están resueltos; lo demás no", () => {
    expect(isSettled(occurrence({ state: "paid" }))).toBe(true);
    expect(isSettled(occurrence({ state: "skipped" }))).toBe(true);
    expect(isSettled(occurrence({ state: "expected" }))).toBe(false);
    expect(isSettled(occurrence({ state: "overdue" }))).toBe(false);
  });

  it("lo normal no lleva etiqueta: ponerle una a todo esconde las dos que importan", () => {
    expect(chargeLabel(occurrence({ state: "expected" }))).toBeNull();
  });

  it("lo resuelto y lo vencido sí", () => {
    expect(chargeLabel(occurrence({ state: "paid" }))).toBe("Pagado");
    expect(chargeLabel(occurrence({ state: "skipped" }))).toBe("Este mes no");
    expect(chargeLabel(occurrence({ state: "overdue" }))).toBe("Sin pagar");
  });

  it("un ingreso no se paga, llega", () => {
    // «Sin pagar» junto a la nómina lee como una deuda propia. El verbo lo
    // decide la dirección, que es lo único que distingue una de otra.
    const salary = { direction: "incoming" as const };

    expect(chargeLabel(occurrence({ ...salary, state: "overdue" }))).toBe("Sin llegar");
    expect(chargeLabel(occurrence({ ...salary, state: "paid" }))).toBe("Recibido");
    expect(chargeVerbs(occurrence(salary)).settle).toBe("Ya llegó");
    expect(chargeVerbs(occurrence()).settle).toBe("Ya lo pagué");
  });

  it("una vez pagado manda lo que salió, no lo que la factura proyectaba", () => {
    // El gimnasio subió de precio. Enseñar la previsión después de que el
    // dinero salió es que la pantalla y el extracto no coincidan.
    expect(chargedAmount(occurrence({ state: "paid", settled_amount: "130000" }))).toBe(
      "130000",
    );
  });

  it("sin pagar, la previsión es lo único que hay", () => {
    expect(chargedAmount(occurrence())).toBe("120000");
  });
});

describe("la letra de la tarjeta", () => {
  it("es la primera del nombre, en mayúscula", () => {
    expect(initialOf("gimnasio")).toBe("G");
    expect(initialOf("  Ñandú  ")).toBe("Ñ");
  });

  it("no revienta con un nombre vacío", () => {
    expect(initialOf("   ")).toBe("·");
  });
});

describe("un cobro respondido por un movimiento que ya estaba", () => {
  const paid = { state: "paid" } as const;

  it("se distingue del que escribió la app", () => {
    expect(isMatched(occurrence({ ...paid, settled_by: "matched" }))).toBe(true);
    expect(isMatched(occurrence({ ...paid, settled_by: "confirmed" }))).toBe(false);
    expect(isMatched(occurrence())).toBe(false);
  });

  it("no ofrece «deshacer el pago», porque no hay nada que borrar", () => {
    const linked = occurrence({ ...paid, settled_by: "matched" });
    const written = occurrence({ ...paid, settled_by: "confirmed" });

    expect(chargeVerbs(linked).undo).toBe("No era este movimiento");
    expect(chargeVerbs(written).undo).toBe("Desmarcar");
  });
});

describe("los cobros del mes, por lo que falta", () => {
  it("primero lo pendiente, por día; después lo resuelto", () => {
    const split = splitMonth([
      occurrence({ bill_id: "luz", due_on: "2026-10-26", state: "expected" }),
      occurrence({ bill_id: "prestamo", due_on: "2026-10-01", state: "paid" }),
      occurrence({ bill_id: "admin", due_on: "2026-10-25", state: "overdue" }),
      occurrence({ bill_id: "revista", due_on: "2026-10-09", state: "skipped" }),
    ]);

    expect(split.pending.map((each) => each.bill_id)).toEqual(["admin", "luz"]);
    expect(split.done.map((each) => each.bill_id)).toEqual(["prestamo", "revista"]);
  });

  it("dice cuándo vence en palabras que dicen si importa hoy", () => {
    const today = "2026-10-26";

    expect(dueLabel(occurrence({ due_on: "2026-10-26" }), today)).toBe("vence hoy");
    expect(dueLabel(occurrence({ due_on: "2026-10-27" }), today)).toBe("vence mañana");
    expect(dueLabel(occurrence({ due_on: "2026-10-30" }), today)).toBe(
      "vence en 4 días",
    );
    expect(dueLabel(occurrence({ due_on: "2026-10-25" }), today)).toBe(
      "venció hace 1 día",
    );
    expect(
      dueLabel(occurrence({ due_on: "2026-10-20", state: "overdue" }), today),
    ).toBe("atrasado 6 días");
  });

  it("un ingreso llega, no vence", () => {
    const salary = { direction: "incoming" as const };

    expect(
      dueLabel(occurrence({ ...salary, due_on: "2026-10-26" }), "2026-10-26"),
    ).toBe("llega hoy");
    expect(
      dueLabel(occurrence({ ...salary, due_on: "2026-10-24" }), "2026-10-26"),
    ).toBe("debía llegar hace 2 días");
  });
});

describe("cómo se paga cada factura", () => {
  it("la que se cobra sola, desde el día en que se armó", () => {
    const armed = bill({ autopay: true, autopay_from: "2026-10-02" });

    expect(paymentMode(armed, "2026-11-01")).toBe("automatic");
    // Arming is not retroactive: the charge before it is still the owner's.
    expect(paymentMode(armed, "2026-10-01")).toBe("manual");
  });

  it("la que el banco ya pagó alguna vez, o la que nombra a su comercio", () => {
    expect(paymentMode(bill({ reported_by_bank: true }), "2026-10-26")).toBe("bank");
    expect(paymentMode(bill({ merchant_id: "celsia" }), "2026-10-26")).toBe("bank");
    expect(paymentMode(bill(), "2026-10-26")).toBe("manual");
  });

  it("cada una dice qué va a pasar", () => {
    const due = occurrence({ due_on: "2026-10-26" });
    const day = (iso: string) => iso;

    expect(pendingHint("bank", due, day)).toBe(
      "Se marca solo cuando llegue el correo del banco.",
    );
    expect(pendingHint("automatic", due, day)).toBe(
      "Si para el 2026-10-31 no llega nada del banco, Finflow lo anota solo.",
    );
    expect(pendingHint("manual", due, day)).toBe(
      "Tu banco no lo avisa: márcalo cuando lo pagues.",
    );
  });

  it("y lo resuelto dice cómo se resolvió", () => {
    expect(doneHow(occurrence({ state: "paid", settled_by: "matched" }), bill())).toBe(
      "llegó del banco",
    );
    expect(
      doneHow(occurrence({ state: "paid", settled_by: "confirmed" }), bill()),
    ).toBe("lo marcaste tú");
    expect(
      doneHow(
        occurrence({ state: "paid", settled_by: "confirmed" }),
        bill({ autopay: true }),
      ),
    ).toBe("lo anotó Finflow");
    expect(doneHow(occurrence({ state: "skipped" }), bill())).toBe("este mes no");
  });
});

describe("cómo va cada factura este mes", () => {
  it("dice pagada cuando todos sus cobros del mes están pagados", () => {
    expect(monthReading(bill(), [occurrence({ state: "paid" })])).toEqual({
      status: "done",
      label: "Pagada",
    });
  });

  it("dice por pagar mientras nadie responde por el cobro", () => {
    expect(monthReading(bill(), [occurrence()]).label).toBe("Por pagar");
  });

  it("pone el atraso por encima de lo demás", () => {
    const reading = monthReading(bill(), [
      occurrence({ state: "paid" }),
      occurrence({ due_on: "2026-09-18", state: "overdue" }),
    ]);

    expect(reading).toEqual({ status: "late", label: "Atrasada" });
  });

  it("cuenta cuántos van cuando el mes tiene más de un cobro", () => {
    const reading = monthReading(bill({ direction: "incoming" }), [
      occurrence({ direction: "incoming", state: "paid" }),
      occurrence({ direction: "incoming", due_on: "2026-09-18" }),
    ]);

    expect(reading).toEqual({ status: "pending", label: "1 de 2 recibidas" });
  });

  it("separa el mes saltado del mes pagado", () => {
    expect(monthReading(bill(), [occurrence({ state: "skipped" })]).status).toBe(
      "skipped",
    );
  });

  it("no inventa un estado cuando la factura no cobra este mes", () => {
    expect(monthReading(bill(), [occurrence({ bill_id: "otra" })])).toEqual({
      status: "none",
      label: "Sin cobro este mes",
    });
  });

  it("una factura en pausa no reporta mes, aunque tenga un cobro atrasado", () => {
    const reading = monthReading(bill({ status: "paused" }), [
      occurrence({ state: "overdue" }),
    ]);

    expect(reading.status).toBe("paused");
  });
});

describe("el monto mientras se escribe", () => {
  it("agrupa los miles a medida que llegan", () => {
    expect(["1", "12", "1200", "1.2000", "12.0000"].map(typeAmount)).toEqual([
      "1",
      "12",
      "1.200",
      "12.000",
      "120.000",
    ]);
  });

  it("deja escribir los centavos", () => {
    expect(typeAmount("12,")).toBe("12,");
    expect(typeAmount("12,5")).toBe("12,5");
    expect(typeAmount("12,50")).toBe("12,50");
  });

  it("una coma de miles pegada no se vuelve decimal", () => {
    // «120,000» read as 120 pesos would be a bill a thousand times smaller.
    expect(typeAmount("120,000")).toBe("120.000");
    expect(typeAmount("1,234,567")).toBe("1.234.567");
  });

  it("quita lo que no es un número", () => {
    expect(typeAmount("$ 120.000 COP")).toBe("120.000");
    expect(typeAmount("abc")).toBe("");
    expect(typeAmount("007")).toBe("7");
  });

  it("lo que se ve es siempre lo que se envía", () => {
    for (const raw of ["1200", "12,5", "120,000", "1.234.567,89", "0,50"]) {
      expect(parseAmount(typeAmount(raw))).toBe(parseAmount(raw));
    }
  });
});

describe("corregir un monto ya escrito", () => {
  /** Presses Backspace `times` times with the caret where the bar is. */
  function backspace(marked: string, times: number): string {
    let caret = marked.indexOf("|");
    let value = marked.replace("|", "");
    for (let i = 0; i < times; i++) {
      const raw = value.slice(0, caret - 1) + value.slice(caret);
      const next = editAmount({ before: value, raw, caret: caret - 1 });
      value = next.value;
      let left = next.behind;
      caret = value.length;
      while (caret > 0 && left > 0) {
        caret -= 1;
        if (value[caret] !== ".") left -= 1;
      }
    }
    return `${value.slice(0, caret)}|${value.slice(caret)}`;
  }

  it("borrar en el medio borra ahí, aunque haya un punto por delante", () => {
    expect(backspace("1.234|.567", 1)).toBe("123.|567");
    expect(backspace("1.234|.567", 2)).toBe("12.|567");
    expect(backspace("1.234.|567", 1)).toBe("123.|567");
    expect(backspace("1.234|.567", 4)).toBe("|567");
  });

  it("Supr sobre un punto borra el dígito que sigue", () => {
    const next = editAmount({
      before: "1.234",
      raw: "1234",
      caret: 1,
      forward: true,
    });
    expect(next).toMatchObject({ value: "134", behind: 2 });
  });

  it("borrar un tercer decimal devuelve los centavos, no cien veces más", () => {
    const slip = editAmount({ before: "12,50", raw: "12,505", caret: 6 });
    expect(slip.value).toBe("12.505");

    const back = editAmount({
      before: slip.value,
      raw: "12.50",
      caret: 5,
      undo: slip.undo,
    });
    expect(back.value).toBe("12,50");
  });

  it("pero quien separa los miles con coma puede seguir escribiendo", () => {
    let value = "";
    let undo = null as ReturnType<typeof editAmount>["undo"];
    for (const key of "1,234,567") {
      const raw = value + key;
      ({ value, undo } = editAmount({ before: value, raw, caret: raw.length, undo }));
    }
    expect(value).toBe("1.234.567");
  });
});
