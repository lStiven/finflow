/**
 * Drive the way in, «Tu cuenta» and «Configuración», in a real browser.
 *
 *   just up             # emulator, seeded data, API and workers
 *   just web            # the frontend, in another terminal
 *   just e2e-acceso     # this
 *
 * 1. **What is wrong is said under its box**, with the focus in it, and an
 *    address already typed is never lost: not by a wrong password, not by
 *    changing between «Entrar» and «Crear cuenta», not by coming back from
 *    the code.
 * 2. **Recovering and resetting a password** end saying what comes next.
 * 3. **«Tu cuenta»**: a new name reaches the API; unlinking Telegram asks
 *    first. **«Configuración»**: a switch moves when the server answers and
 *    stays when it fails; the floor shows only while movements are announced;
 *    without a Telegram there are no switches, and connecting is offered.
 * 4. **Changing the password** keeps this session, and the new one signs in.
 * 5. **The code is spent once**: a registration that fails is sent again with
 *    what it bought. And the notice of what is left to connect is drawn at
 *    once, not when the API answers.
 * 6. Nothing scrolls sideways at 390 or 320 px, and nothing logs an error.
 *
 * The endpoints that send mail are answered here, in the browser, so no
 * message ever leaves; so is Telegram, which no local stack can confirm. The
 * rest is the real API, as a person of this run's own.
 */

import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const WEB = process.env.FINFLOW_WEB_URL ?? "http://localhost:5173";
const API = process.env.FINFLOW_API_URL ?? "http://localhost:8000";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const EMAIL = `e2e-acceso-${Date.now().toString(36)}@finflow.local`;
const PASSWORD = "una frase larga de prueba";
const NEW_PASSWORD = "otra frase larga de prueba";

const steps = [];
let failures = 0;

function check(what, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  steps.push(`${ok ? "  ok  " : " FALLA"} ${what}`);
  if (!ok) {
    failures += 1;
    steps.push(`        esperaba: ${JSON.stringify(expected)}`);
    steps.push(`        recibió:  ${JSON.stringify(actual)}`);
  }
}

async function reachable(url) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(2000) });
    return true;
  } catch {
    return false;
  }
}

/** Through the use case, not the endpoint: see `scripts/e2e_connect_fixture.py`. */
function person() {
  return execFileSync(
    "uv",
    [
      "run",
      "python",
      "scripts/e2e_connect_fixture.py",
      "person",
      EMAIL,
      "--password",
      PASSWORD,
    ],
    {
      cwd: ROOT,
      env: { ...process.env, ENV_FILE: ".env", PYTHONPATH: "src" },
      encoding: "utf8",
    },
  ).trim();
}

/** What has the focus, by the label of its field. */
const focused = (page) =>
  page.evaluate(() => document.activeElement?.labels?.[0]?.textContent ?? null);

const sideways = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

const json = (status, body) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

async function theDoor(page, forcing) {
  const submit = page.locator('form button[type="submit"]');
  const email = page.getByLabel("Correo", { exact: true });
  const password = page.getByLabel("Contraseña", { exact: true });
  const alert = page.getByRole("alert").first();

  for (const path of ["verification/request", "password/forgot", "password/reset"]) {
    await page.route(`${API}/identity/${path}`, (route) =>
      route.fulfill(json(202, {})),
    );
  }
  await page.route(`${API}/identity/verification/confirm`, (route) =>
    route.fulfill(json(410, { detail: "expired" })),
  );

  await page.goto(`${WEB}/login`, { waitUntil: "networkidle" });
  await submit.click();
  check(
    "sin correo, lo dice y el foco va ahí",
    [await alert.innerText(), await focused(page)],
    ["Escribe tu correo.", "Correo"],
  );

  await email.fill(EMAIL);
  await password.fill("esta no es la clave");
  await submit.click();
  await alert.waitFor();
  check(
    "con la contraseña mal, el correo se queda y el foco va a la contraseña",
    [await alert.innerText(), await email.inputValue(), await focused(page)],
    ["Correo o contraseña incorrectos", EMAIL, "Contraseña"],
  );

  await page.getByRole("tab", { name: "Crear cuenta" }).click();
  await page.getByLabel("Nombre", { exact: true }).waitFor();
  check("al pasar a «Crear cuenta» el correo sigue", await email.inputValue(), EMAIL);
  await password.fill("corta");
  await submit.click();
  check(
    "una contraseña corta no se envía",
    await alert.innerText(),
    "Mínimo 8 caracteres. Una frase larga sirve.",
  );
  await password.fill(PASSWORD);
  await submit.click();
  const code = page.getByLabel("Código", { exact: true });
  await code.waitFor();
  check(
    "el código se pide en su propio paso, con el foco",
    await focused(page),
    "Código",
  );
  await code.fill("123 456");
  await submit.click();
  await alert.waitFor();
  check(
    "un código vencido lo dice bajo su campo",
    await alert.innerText(),
    "El código venció. Pide uno nuevo.",
  );

  // The code works once. What it bought is kept, so a registration that fails
  // is sent again without asking for another.
  let confirmed = 0;
  const tickets = [];
  const answers = [500, 403, 500, 403];
  await page.route(`${API}/identity/verification/confirm`, (route) => {
    confirmed += 1;
    return route.fulfill(json(200, { verification_token: "prueba", expires_at: 1 }));
  });
  await page.route(`${API}/identity/register`, (route) => {
    tickets.push(route.request().postDataJSON().verification_token);
    return route.fulfill(json(answers[tickets.length - 1] ?? 500, {}));
  });
  // Whoever typed this has no account yet, so signing in is refused too.
  await page.route(`${API}/identity/login`, (route) => route.fulfill(json(401, {})));
  forcing.on = true;
  await code.fill("123456");
  await submit.click();
  await page.getByText("El servidor falló. Intenta de nuevo.").waitFor();
  check(
    "si el registro falla, el código aceptado se conserva",
    [await code.inputValue(), await submit.isEnabled()],
    ["123456", true],
  );
  await submit.click();
  await page.getByText("La verificación caducó. Pide un código nuevo.").waitFor();
  check(
    "reintentar no vuelve a gastar el código",
    [confirmed, tickets],
    [1, ["prueba", "prueba"]],
  );
  check(
    "si ya no sirve, el foco va a pedir otro",
    [
      await code.inputValue(),
      await page.evaluate(() => document.activeElement?.textContent),
    ],
    ["", "Reenviar código"],
  );
  await page.unroute(`${API}/identity/login`);

  // The account was made and only the answer was lost: it is theirs already.
  await code.fill("123456");
  await submit.click();
  await page.getByText("El servidor falló. Intenta de nuevo.").waitFor();
  await submit.click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  check(
    "si la cuenta sí se había creado, reintentar entra en ella",
    await page.evaluate(() => window.localStorage.getItem("finflow.session") !== null),
    true,
  );
  await page.evaluate(() => window.localStorage.removeItem("finflow.session"));
  forcing.on = false;

  await page.goto(`${WEB}/login`, { waitUntil: "networkidle" });
  await page.getByRole("tab", { name: "Crear cuenta" }).click();
  await email.fill(EMAIL);
  await password.fill(PASSWORD);
  await submit.click();
  await code.waitFor();
  await page.getByRole("button", { name: "Usar otro correo" }).click();
  await email.waitFor();
  check("volver no pierde el correo", await email.inputValue(), EMAIL);

  await page.getByRole("tab", { name: "Entrar" }).click();
  await page.getByRole("link", { name: "¿Olvidaste tu contraseña?" }).click();
  await page.getByRole("heading", { name: "¿Olvidaste tu contraseña?" }).waitFor();
  await email.fill(EMAIL);
  await submit.click();
  await page.getByRole("heading", { name: "Revisa tu correo" }).waitFor();
  check("recuperar termina diciendo dónde mirar", await submit.count(), 0);

  await page.goto(`${WEB}/restablecer?token=prueba`, { waitUntil: "networkidle" });
  await page.getByLabel("Contraseña nueva").fill(PASSWORD);
  await page.getByLabel("Repítela").fill("otra cosa");
  await submit.click();
  check(
    "si no coinciden, lo dice en la segunda",
    [await alert.innerText(), await focused(page)],
    ["Las dos contraseñas no coinciden.", "Repítela"],
  );
  await page.getByLabel("Repítela").fill(PASSWORD);
  await submit.click();
  await page.getByRole("heading", { name: "Contraseña guardada" }).waitFor();
  check(
    "y al guardarla lleva a entrar",
    await page.getByRole("link", { name: "Entrar" }).getAttribute("href"),
    "/login",
  );
  check("el acceso no se va de lado", await sideways(page), false);
}

async function signIn(page, password) {
  await page.goto(`${WEB}/login`, { waitUntil: "networkidle" });
  await page.getByLabel("Correo", { exact: true }).fill(EMAIL);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await page.evaluate(() => {
    const { userId } = JSON.parse(window.localStorage.getItem("finflow.session"));
    window.localStorage.setItem(
      `finflow.onboarding.${userId}`,
      JSON.stringify({ welcomeSeen: true, introSeen: true, readyCelebrated: true }),
    );
  });
}

/** What is left to connect is on screen before the API answers again. */
async function theNotice(page) {
  const notice = page.getByText("Te falta conectar tu banco");
  await notice.waitFor();
  const setup = `${API}/ingestion/setup`;
  await page.route(setup, () => {});
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { level: 1 }).waitFor();
  check(
    "el aviso de conectar el banco no espera al servidor",
    await notice.isVisible(),
    true,
  );
  await page.unroute(setup);
}

async function theAccount(page, token, forcing) {
  // A chat already linked: what only Telegram can confirm.
  let linked = true;
  let failing = false;
  const movement = {
    alert_type: "movement",
    enabled: true,
    minimum_amount: null,
    minimum_currency: "COP",
  };
  const channel = () => ({
    channel_id: "e2e",
    kind: "telegram",
    status: "verified",
    chat_hint: "…6789",
    label: "Ana",
    created_at: 1,
    verified_at: 1,
    preferences: [movement],
  });
  await page.route(`${API}/alerts/channels**`, (route) =>
    route.fulfill(json(200, { channels: linked ? [channel()] : [] })),
  );
  await page.route(`${API}/alerts/channels/e2e`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.continue();
    if (failing) return route.fulfill(json(500, {}));
    if (request.method() === "DELETE") {
      linked = false;
      return route.fulfill({ status: 204 });
    }
    Object.assign(movement, request.postDataJSON());
    return route.fulfill(json(200, channel()));
  });

  await page.goto(`${WEB}/perfil`, { waitUntil: "networkidle" });
  check(
    "el correo se dice una sola vez",
    await page.locator("main").getByText(EMAIL).count(),
    1,
  );

  const save = page.getByRole("button", { name: "Guardar", exact: true });
  check("sin cambios no hay nada que guardar", await save.count(), 0);
  await page.getByLabel("Nombre", { exact: true }).fill("Ana Prueba");
  await save.click();
  await page.getByRole("status").filter({ hasText: "Guardado." }).waitFor();
  const me = await fetch(`${API}/identity/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  check("el nombre llega a la API", (await me.json()).name, "Ana Prueba");

  check(
    "Perfil ya no repite los interruptores",
    await page.getByRole("switch").count(),
    0,
  );
  await page.getByRole("link", { name: "Elegir qué te avisa" }).click();
  await page.getByRole("heading", { level: 1, name: "Configuración" }).waitFor();
  check(
    "Configuración tiene los tres avisos",
    await Promise.all(
      ["Movimientos", "Resumen de la semana", "Facturas"].map((name) =>
        page.getByRole("switch", { name, exact: true }).count(),
      ),
    ),
    [1, 1, 1],
  );

  const floor = page.getByLabel("No avisar por debajo de");
  await floor.fill("20.000");
  await page.getByRole("button", { name: "Guardar mínimo" }).click();
  await page.getByText("Mínimo guardado.").waitFor();
  check("el mínimo llega a la API", movement.minimum_amount, "20000");

  const toggle = page.getByRole("switch", { name: "Movimientos" });
  await toggle.click();
  await page.getByText("Ya no te avisamos de los movimientos.").waitFor();
  check("el interruptor se mueve", await toggle.getAttribute("aria-checked"), "false");
  check("sin Movimientos no hay mínimo que poner", await floor.count(), 0);
  failing = true;
  forcing.on = true;
  await toggle.click();
  await page.getByRole("alert").first().waitFor();
  check(
    "si el servidor falla, se queda donde estaba",
    await toggle.getAttribute("aria-checked"),
    "false",
  );
  failing = false;

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    check(`a ${width} px Configuración no se va de lado`, await sideways(page), false);
  }
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto(`${WEB}/perfil`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Desvincular Telegram" }).click();
  await page.getByText("¿Desvincular Telegram?").waitFor();
  check("desvincular pregunta antes", linked, true);
  await page.getByRole("button", { name: "Sí, desvincular" }).click();
  await page.getByRole("status").filter({ hasText: "Telegram desvinculado" }).waitFor();
  await page.getByRole("button", { name: "Conectar Telegram" }).waitFor();
  check("y al aceptar, lo hace", linked, false);

  await page.goto(`${WEB}/configuracion`, { waitUntil: "networkidle" });
  check(
    "sin Telegram, Configuración ofrece conectarlo y ningún interruptor",
    [
      await page.getByRole("button", { name: "Conectar Telegram" }).count(),
      await page.getByRole("switch").count(),
    ],
    [1, 0],
  );
  await page.goto(`${WEB}/perfil`, { waitUntil: "networkidle" });

  await page.getByRole("button", { name: /^Cambiar contraseña/ }).click();
  const change = page.locator('form button[type="submit"]', {
    hasText: "Cambiar contraseña",
  });
  await page.getByLabel("Contraseña actual").fill("esta no es la clave");
  await page.getByLabel("Contraseña nueva").fill(NEW_PASSWORD);
  await page.getByLabel("Repítela").fill(NEW_PASSWORD);
  await change.click();
  await page.getByText("Esa no es tu contraseña actual.").waitFor();
  check(
    "con la actual mal, el foco va a ella",
    await focused(page),
    "Contraseña actual",
  );
  await page.getByLabel("Contraseña actual").fill(PASSWORD);
  await change.click();
  await page.getByRole("status").filter({ hasText: "Contraseña cambiada" }).waitFor();
  check("al cambiarla se sigue dentro", new URL(page.url()).pathname, "/perfil");

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    check(`a ${width} px Perfil no se va de lado`, await sideways(page), false);
  }
  await page.setViewportSize({ width: 390, height: 844 });

  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await page.waitForURL(/\/login/);
  await signIn(page, NEW_PASSWORD);
  check("y con la nueva se entra", new URL(page.url()).pathname, "/");
}

async function main() {
  for (const url of [WEB, API]) {
    if (!(await reachable(url))) {
      console.error(
        `No hay nada escuchando en ${url}. Hacen falta «just up» y «just web».`,
      );
      process.exitCode = 1;
      return;
    }
  }

  const token = person();
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: "es-CO",
    timezoneId: "America/Bogota",
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const problems = [];
  const forcing = { on: false };
  page.on("pageerror", (error) => problems.push(`error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    // Refusals this walks into on purpose, and what an empty account answers.
    if (/\b(401|403|404|410)\b/.test(message.text())) return;
    if (forcing.on && message.text().includes("500")) return;
    problems.push(`console: ${message.text()}`);
  });

  try {
    await theDoor(page, forcing);
    await signIn(page, PASSWORD);
    await theNotice(page);
    await theAccount(page, token, forcing);
    check("la pantalla no registró errores", problems, []);
  } catch (error) {
    failures += 1;
    steps.push(` FALLA ${error.message}`);
  } finally {
    await browser.close();
  }

  console.log(steps.join("\n"));
  console.log(
    failures === 0
      ? "\ne2e acceso: todo bien. Se entra, se corrige y nada escrito se pierde."
      : `\ne2e acceso: ${failures} problema(s).`,
  );
  process.exitCode = failures === 0 ? 0 : 1;
}

await main();
