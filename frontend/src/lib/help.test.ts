import { describe, expect, it } from "vitest";
import {
  HINT_VISITS,
  parseHints,
  parseSeen,
  wantsDot,
  wantsRing,
  withSeen,
} from "@/lib/help";

describe("the screens whose explanation was read", () => {
  it("starts empty", () => {
    expect(parseSeen(null)).toEqual([]);
    expect(parseSeen("")).toEqual([]);
  });

  it("reads back what was stored", () => {
    expect(parseSeen('["facturas","presupuestos"]')).toEqual([
      "facturas",
      "presupuestos",
    ]);
  });

  /* Written by an older build, or edited by hand: never a crash. */
  it("degrades to nothing seen when the entry is not a list of names", () => {
    expect(parseSeen("{not json")).toEqual([]);
    expect(parseSeen('{"facturas":true}')).toEqual([]);
    expect(parseSeen('["facturas",3,null]')).toEqual(["facturas"]);
  });

  it("adds a screen once", () => {
    expect(withSeen([], "cuentas")).toEqual(["cuentas"]);
    expect(withSeen(["cuentas"], "cuentas")).toEqual(["cuentas"]);
  });
});

describe("the hint that points at an unread explanation", () => {
  const visited = (visits: number, rang = false) => ({ visits, rang });

  it("keeps the dot for a few visits and then gives up", () => {
    expect(wantsDot(false, undefined)).toBe(true);
    expect(wantsDot(false, visited(HINT_VISITS - 1))).toBe(true);
    expect(wantsDot(false, visited(HINT_VISITS))).toBe(false);
  });

  /* Includes everybody who closed the old panel, which stored the same list. */
  it("says nothing to somebody who already read it", () => {
    expect(wantsDot(true, undefined)).toBe(false);
    expect(wantsRing(true, undefined, false)).toBe(false);
  });

  it("rings once per screen, and once per sitting", () => {
    expect(wantsRing(false, undefined, false)).toBe(true);
    expect(wantsRing(false, visited(1, true), false)).toBe(false);
    expect(wantsRing(false, undefined, true)).toBe(false);
  });

  it("reads back what was stored, and ignores what is not a hint", () => {
    expect(parseHints(null)).toEqual({});
    expect(parseHints("{not json")).toEqual({});
    expect(parseHints('["cuentas"]')).toEqual({});
    expect(
      parseHints('{"cuentas":{"visits":2,"rang":true},"facturas":7,"reportes":null}'),
    ).toEqual({ cuentas: { visits: 2, rang: true } });
  });
});
