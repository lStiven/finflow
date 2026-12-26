/**
 * What stops the sign-in form before it is sent, and in which box.
 *
 * Only what the person can fix without the server: an empty box, an address
 * that is not one, a password too short to register with. Whether the address
 * has an account, or the password is right, is the API's to say — and it says
 * the same thing for both.
 */

import { newPasswordIssue } from "@/auth/password";

export type AccessMode = "login" | "register";
export type AccessField = "email" | "password";
export type AccessProblem = { field: AccessField; message: string };

/** Something, an «@», something with a dot in it. The code proves the rest. */
const LOOKS_LIKE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function emailIssue(value: string): string | undefined {
  const email = value.trim();
  if (email === "") return "Escribe tu correo.";
  if (!LOOKS_LIKE_EMAIL.test(email)) {
    return "Ese correo no está completo. Debe verse así: tu@correo.com";
  }
  return undefined;
}

export function accessProblem(
  mode: AccessMode,
  { email, password }: { email: string; password: string },
): AccessProblem | undefined {
  const wrongEmail = emailIssue(email);
  if (wrongEmail) return { field: "email", message: wrongEmail };

  // Length is asked of a password being chosen. One that already exists is
  // whatever it is, and the server answers for it.
  const wrongPassword =
    mode === "register"
      ? newPasswordIssue(password)
      : password === ""
        ? "Escribe tu contraseña."
        : undefined;
  if (wrongPassword) return { field: "password", message: wrongPassword };

  return undefined;
}

/**
 * Whether a registration that failed can be sent again with the same ticket.
 *
 * The code buys one ticket and is gone, so sending the code again is always
 * refused. The ticket is worth trying again unless the answer rules it out:
 * 403 is one spent or expired, 409 comes after spending it, and so can 422.
 */
export function ticketSurvives(status: number): boolean {
  return status !== 403 && status !== 409 && status !== 422;
}
