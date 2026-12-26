import { describe, expect, it } from "vitest";
import {
  decimalOf,
  editAmount,
  editSignedAmount,
  formatAmountInput,
  parseAmount,
  plainAmount,
  typeAmount,
} from "@/lib/amount";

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

describe("una cifra que puede ser cero o negativa", () => {
  it("el cero y el menos son respuestas", () => {
    expect(decimalOf("0")).toBe("0");
    expect(decimalOf("-1.234.567,5")).toBe("-1234567.5");
    expect(decimalOf(" 1.250 ")).toBe("1250");
  });

  it("lo que no es una cifra no se adivina", () => {
    expect(decimalOf("")).toBeNull();
    expect(decimalOf("-")).toBeNull();
    expect(decimalOf("mil")).toBeNull();
    expect(decimalOf("1-2")).toBeNull();
  });

  it("lo vacío y lo malo llegan tal cual a quien revisa", () => {
    expect(plainAmount("")).toBe("");
    expect(plainAmount("-")).toBe("-");
    expect(plainAmount("2.000.000")).toBe("2000000");
  });

  it("al escribir se conserva el menos, y se puede quitar", () => {
    expect(editSignedAmount({ before: "", raw: "-", caret: 1 }).value).toBe("-");
    expect(editSignedAmount({ before: "-123", raw: "-1234", caret: 5 })).toMatchObject({
      value: "-1.234",
      behind: 0,
    });
    expect(editSignedAmount({ before: "-1.234", raw: "1.234", caret: 0 }).value).toBe(
      "1.234",
    );
  });
});

/** Types a text key by key, the way the field hears it. */
function type(text: string, from = "") {
  let value = from;
  let undo = null as ReturnType<typeof editAmount>["undo"];
  for (const key of text) {
    const raw = value + key;
    ({ value, undo } = editAmount({
      before: value,
      raw,
      caret: raw.length,
      inserted: key,
      undo,
    }));
  }
  return value;
}

const paste = (text: string) =>
  editAmount({ before: "", raw: text, caret: text.length, inserted: text }).value;

describe("un punto donde va la coma", () => {
  it("tecleado, separa los centavos", () => {
    expect(type("12.50")).toBe("12,50");
    expect(type("1250.5")).toBe("1.250,5");
  });

  it("y quien escribe sus propios miles no pierde nada", () => {
    expect(type("1.250")).toBe("1.250");
    expect(type("1.234.567")).toBe("1.234.567");
    expect(type("1,234,567")).toBe("1.234.567");
    expect(type("1.234.567,89")).toBe("1.234.567,89");
  });

  it("puesto en el medio, también", () => {
    expect(
      editAmount({ before: "1.250", raw: "1.2.50", caret: 4, inserted: "." }),
    ).toMatchObject({ value: "12,50", behind: 2 });
  });

  it("pegado con centavos, los conserva", () => {
    expect(paste("12.50")).toBe("12,50");
    expect(paste("$ 1,250.50")).toBe("1.250,50");
    expect(paste("1.250")).toBe("1.250");
    expect(paste("1.250.000")).toBe("1.250.000");
  });

  it("un segundo separador no multiplica por cien", () => {
    expect(type("12,50.")).toBe("12,50");
    expect(type("12,50,")).toBe("12,50");
    expect(type("12..5")).toBe("12,5");
  });

  it("borrar el final de unos miles no los vuelve centavos", () => {
    expect(editAmount({ before: "1.250", raw: "1.25", caret: 4 }).value).toBe("125");
  });

  it("vale igual con un menos delante", () => {
    expect(
      editSignedAmount({ before: "", raw: "-12.50", caret: 6, inserted: "-12.50" })
        .value,
    ).toBe("-12,50");
  });
});

describe("una cifra guardada con más de dos decimales", () => {
  it("se muestra al centavo, y vuelve sin multiplicarse por mil", () => {
    expect(formatAmountInput("18500.125")).toBe("18.500,13");
    expect(decimalOf(formatAmountInput("18500.125"))).toBe("18500.13");
    expect(formatAmountInput("999.995")).toBe("1.000");
    expect(formatAmountInput("0.004")).toBe("0");
    expect(formatAmountInput("-0.004")).toBe("0");
    expect(formatAmountInput("-1234.567")).toBe("-1.234,57");
    expect(formatAmountInput("2000.0000")).toBe("2.000");
  });
});
