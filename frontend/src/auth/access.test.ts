import { describe, expect, it } from "vitest";
import { accessProblem, emailIssue, ticketSurvives } from "@/auth/access";
import { LENGTH_MESSAGE } from "@/auth/password";

describe("emailIssue", () => {
  it("accepts an address, spaces around it included", () => {
    expect(emailIssue("ana@correo.com")).toBeUndefined();
    expect(emailIssue("  ana@correo.com ")).toBeUndefined();
  });

  it("tells an empty box from an unfinished address", () => {
    expect(emailIssue("  ")).toBe("Escribe tu correo.");
    for (const unfinished of ["ana", "ana@", "ana@correo", "@correo.com", "a b@c.co"]) {
      expect(emailIssue(unfinished)).toMatch(/no está completo/);
    }
  });
});

describe("accessProblem", () => {
  const filled = { email: "ana@correo.com", password: "una frase larga" };

  it("lets a filled form through", () => {
    expect(accessProblem("login", filled)).toBeUndefined();
    expect(accessProblem("register", filled)).toBeUndefined();
  });

  it("points at the email first", () => {
    expect(accessProblem("login", { email: "", password: "" })?.field).toBe("email");
  });

  it("asks length only of a password being chosen", () => {
    const short = { ...filled, password: "corta" };
    expect(accessProblem("login", short)).toBeUndefined();
    expect(accessProblem("register", short)).toEqual({
      field: "password",
      message: LENGTH_MESSAGE,
    });
  });

  it("does not send an empty password", () => {
    expect(accessProblem("login", { ...filled, password: "" })).toEqual({
      field: "password",
      message: "Escribe tu contraseña.",
    });
  });
});

describe("ticketSurvives", () => {
  it("keeps it when nothing says it was spent", () => {
    // No answer, too many attempts, and a server that fell over.
    for (const status of [0, 429, 500, 503]) expect(ticketSurvives(status)).toBe(true);
  });

  it("lets it go when the API refused it or already used it", () => {
    for (const status of [403, 409, 422]) expect(ticketSurvives(status)).toBe(false);
  });
});
