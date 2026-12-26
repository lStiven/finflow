import { beforeEach, describe, expect, it } from "vitest";
import {
  forgetOutcome,
  noteDeleted,
  noteEntered,
  readOutcome,
  toldEntered,
  wasJustEntered,
} from "@/movements/outcome";

describe("lo que se acaba de hacer con un movimiento", () => {
  beforeEach(forgetOutcome);

  it("su pantalla lo dice una vez, y la lista todavía lo señala", () => {
    noteEntered("m1");
    expect(wasJustEntered("m1")).toBe(true);
    expect(wasJustEntered("m2")).toBe(false);

    toldEntered("m1");
    expect(wasJustEntered("m1")).toBe(false);
    expect(readOutcome().enteredId).toBe("m1");
  });

  it("la lista lo dice una sola vez", () => {
    noteDeleted("Wok 93");
    expect(readOutcome()).toEqual({ enteredId: null, deleted: "Wok 93" });
    forgetOutcome();
    expect(readOutcome()).toEqual({ enteredId: null, deleted: null });
  });
});
