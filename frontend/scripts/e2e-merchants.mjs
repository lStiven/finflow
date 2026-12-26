/**
 * Drive the merchants review queue in a real browser, and check the API.
 *
 *   just up               # emulator, seeded data, API and workers
 *   just web              # the frontend, in another terminal
 *   just e2e-comercios    # this
 *
 * UX-12 made both common answers to «¿es este negocio?» one tap, in the list:
 *
 * 1. **Each merchant waiting for review offers both answers in one row**, at
 *    44 px on a phone: its category as a control, and «Está bien».
 * 2. **«Está bien» confirms it** in the API, and a failure says so instead of
 *    leaving the row exactly where it was.
 * 3. **Choosing a category is the answer**: it saves at once, the API has
 *    the one chosen, correcting it also counts as reviewing it, and the
 *    screen says so above the list.
 * 4. **A movement leads to its merchant**: its name on the movement opens the
 *    merchant's page, and that page's way back returns to the movement.
 * 5. **The queue is worked through without looking for the place again**: the
 *    focus goes to the next row, and the last one says «Todo revisado».
 * 6. **A merchant's page**: a new name shows in its title; merging says which
 *    one disappears before doing it; taking a spelling out leads to where it
 *    went.
 * 7. **A category of one's own** is written, renamed and deleted in its sheet.
 * 8. Nothing scrolls sideways at 390 or 320 px, and nothing logs an error.
 *
 * Reviewing cannot be undone, so the seeded queue is left alone: this
 * registers its own person, approves their bank, and delivers two alerts
 * through the local webhook — the same seam the connect suite uses — so the
 * merchants it reviews are its own. That person stays in the emulator.
 */

import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const WEB = process.env.FINFLOW_WEB_URL ?? "http://localhost:5173";
const API = process.env.FINFLOW_API_URL ?? "http://localhost:8000";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const RUN = Date.now().toString(36);

const BANK_DOMAIN = "an.notificacionesbancolombia.com";
const BANK_SENDER = `alertasynotificaciones@${BANK_DOMAIN}`;
/** How long the workers may take to turn an alert into a merchant. */
const ARRIVAL_MS = 90_000;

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

  return ok;
}

function note(text) {
  steps.push(`  ··   ${text}`);
}

async function reachable(url) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(2000) });
    return true;
  } catch {
    return false;
  }
}

function client(token) {
  return async (path, init = {}) => {
    const response = await fetch(`${API}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });

    if (!response.ok && response.status !== 204) {
      throw new Error(`${init.method ?? "GET"} ${path} → ${response.status}`);
    }

    return response.status === 204 ? null : response.json();
  };
}

/**
 * A whole account, through the registration use case rather than the
 * endpoint: the endpoint allows ten a quarter hour per address, which a full
 * browser run would exhaust on its own. See `scripts/e2e_connect_fixture.py`.
 */
function person(email, password) {
  return execFileSync(
    "uv",
    [
      "run",
      "python",
      "scripts/e2e_connect_fixture.py",
      "person",
      email,
      "--password",
      password,
    ],
    {
      cwd: ROOT,
      env: { ...process.env, ENV_FILE: ".env", PYTHONPATH: "src" },
      encoding: "utf8",
    },
  ).trim();
}

/** A bank alert, through the local testing webhook. Local only, by design. */
async function deliver(address, body) {
  const response = await fetch(`${API}/ingestion/bank-notifications`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      recipient: address,
      message_id: `<e2e-comercios-${RUN}-${Math.random().toString(36).slice(2)}@finflow.local>`,
      sender: BANK_SENDER,
      subject: "Notificación de compra",
      raw_content: body,
    }),
  });
  if (!response.ok) throw new Error(`webhook → ${response.status}`);
}

async function until(read, done, timeout = ARRIVAL_MS) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (Date.now() > deadline) return value;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

const sideways = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

/**
 * Picks an option in the app's own Select, the way a person does: open it by
 * its label, press the option. The list lives in a portal, so it is found on
 * the page, by the same label.
 */
async function choose(page, scope, label, pick) {
  await scope.getByRole("combobox", { name: label, exact: true }).click();
  const listbox = page.getByRole("listbox", { name: label, exact: true });
  const option =
    "value" in pick
      ? listbox.locator(`[role="option"][data-value="${pick.value}"]`)
      : "label" in pick
        ? listbox.getByRole("option", { name: pick.label, exact: true })
        : listbox.getByRole("option").nth(pick.index);
  await option.click();
}

async function main() {
  for (const [what, url] of [
    ["el frontend", WEB],
    ["la API", API],
  ]) {
    if (!(await reachable(url))) {
      console.error(
        `No hay nada escuchando en ${url} (${what}).\n` +
          "  just up     # emulador, datos de prueba, la API y los procesos\n" +
          "  just web    # el frontend, en otra terminal",
      );
      process.exitCode = 1;

      return;
    }
  }

  const email = `e2e-comercios-${RUN}@finflow.local`;
  const password = "una frase larga de prueba";
  const call = client(person(email, password));

  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: "es-CO",
    timezoneId: "America/Bogota",
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  const problems = [];
  let forcing = false;
  page.on("pageerror", (error) => problems.push(`error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (message.text().includes("404 (Not Found)")) return;
    if (forcing && message.text().includes("500")) return;
    problems.push(`console: ${message.text()}`);
  });

  try {
    // ------------------------------------- two merchants waiting for review
    await call("/identity/inbox", {
      method: "PATCH",
      body: JSON.stringify({ allowed_domains: [BANK_DOMAIN], allowed_addresses: [] }),
    });
    const { address } = await call("/ingestion/setup");
    await deliver(
      address,
      "Bancolombia: Compraste $45.000 en EXITO SUPERINTER CALI con tu T.Cred *1234, el 08/10/2026 a las 10:15",
    );
    await deliver(
      address,
      "Bancolombia: Compraste $18.900 en TIENDAS ARA 123 con tu T.Cred *1234, el 08/10/2026 a las 11:40",
    );

    const queue = await until(
      () => call("/merchants?needs_review=true&limit=10"),
      (view) => view.merchants.length >= 2,
    );
    check("las dos alertas dejan dos comercios por revisar", queue.merchants.length, 2);
    const [first, second] = queue.merchants;
    if (!first || !second) throw new Error("los comercios no llegaron a tiempo");
    note(`«${first.display_name}» y «${second.display_name}»`);

    // ---------------------------------------------------------------- the UI
    await page.goto(`${WEB}/login`, { waitUntil: "domcontentloaded" });
    await page.getByLabel("Correo").fill(email);
    await page.getByLabel("Contraseña").fill(password);
    await page.locator('form button[type="submit"]').click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"));
    await page.evaluate(() => {
      const { userId } = JSON.parse(window.localStorage.getItem("finflow.session"));
      window.localStorage.setItem(
        `finflow.onboarding.${userId}`,
        JSON.stringify({
          welcomeSeen: true,
          introSeen: true,
          addressCopied: true,
          gmailSubmitted: true,
          readyCelebrated: true,
        }),
      );
      window.localStorage.setItem(
        `finflow.help.${userId}`,
        JSON.stringify(["comercios"]),
      );
    });
    await page.goto(`${WEB}/comercios?review=true&search=zzzz`, {
      waitUntil: "networkidle",
    });
    check(
      "buscar algo que no está en la cola no dice que todo está revisado",
      [
        await page.getByText("Todo revisado", { exact: true }).count(),
        await page.getByText("Ninguno por revisar coincide con estos filtros").count(),
      ],
      [0, 1],
    );
    await page.goto(`${WEB}/comercios?review=true&page=2`, {
      waitUntil: "networkidle",
    });
    await page.getByRole("button", { name: "Ver los que quedan" }).click();
    await page.waitForURL((url) => !url.searchParams.has("page"));

    const okFirst = page.getByRole("button", {
      name: `Está bien ${first.display_name}`,
    });
    const categoryOfSecond = page.getByLabel(`Categoría de ${second.display_name}`, {
      exact: true,
    });
    const heights = [];
    for (const button of [okFirst, categoryOfSecond]) {
      const box = await button.boundingBox();
      heights.push(box ? Math.round(box.height) >= 44 : false);
    }
    check("cada comercio ofrece sus dos respuestas en su fila, a 44 px", heights, [
      true,
      true,
    ]);

    // ---------------------------------------- a failed confirm is said
    forcing = true;
    await page.route(`${API}/merchants/${first.id}/confirm`, (route) =>
      route.fulfill({ status: 500, contentType: "application/json", body: "{}" }),
    );
    await okFirst.click();
    const said = page.getByRole("alert");
    await said.first().waitFor({ timeout: 10_000 });
    check("si confirmar falla, la fila lo dice", await said.first().isVisible(), true);
    await page.unroute(`${API}/merchants/${first.id}/confirm`);
    forcing = false;

    // ------------------------------------------------- «Está bien» confirms
    await okFirst.click();
    const confirmed = await until(
      () => call(`/merchants/${first.id}`),
      (merchant) => merchant.needs_review === false,
      10_000,
    );
    check("«Está bien» lo confirma en la API", confirmed.needs_review, false);
    await okFirst.waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
    check("y sale de la cola en pantalla", await okFirst.count(), 0);
    check(
      "el foco ya está en la respuesta del siguiente",
      await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
      `Está bien ${second.display_name}`,
    );

    // ------------------------------- a movement leads to its merchant
    const {
      transactions: [bought],
    } = await call(`/financial/transactions?merchant_id=${first.id}&limit=1`);
    if (!bought) throw new Error(`«${first.display_name}» no tiene movimientos`);
    await page.goto(`${WEB}/transacciones/${bought.id}`, { waitUntil: "networkidle" });
    await page.getByRole("link", { name: first.display_name, exact: true }).click();
    await page.waitForURL((url) => url.pathname === `/comercios/${first.id}`, {
      timeout: 10_000,
    });
    check(
      "el comercio del movimiento abre su pantalla",
      new URL(page.url()).searchParams.get("movement"),
      bought.id,
    );
    await page.getByRole("button", { name: "Volver al movimiento" }).click();
    await page.waitForURL((url) => url.pathname.startsWith("/transacciones/"), {
      timeout: 10_000,
    });
    check(
      "y de ahí se vuelve al movimiento, no a la lista",
      new URL(page.url()).pathname,
      `/transacciones/${bought.id}`,
    );
    await page.goto(`${WEB}/comercios?review=true`, { waitUntil: "networkidle" });

    // ------------------------------- choosing the category is the answer
    const before = (await call(`/merchants/${second.id}`)).category;
    const target = before === "restaurants" ? "education" : "restaurants";
    await choose(page, page, `Categoría de ${second.display_name}`, { value: target });
    const fixed = await until(
      () => call(`/merchants/${second.id}`),
      (merchant) => merchant.category === target,
      10_000,
    );
    check(
      "elegir la categoría la guarda en la API, y eso también lo revisa",
      [fixed.category, fixed.needs_review],
      [target, false],
    );
    await page
      .getByRole("status")
      .filter({ hasText: `Listo: ${second.display_name} quedó en` })
      .waitFor({ timeout: 10_000 })
      .catch(() => {});
    check(
      "y la pantalla lo dice arriba de la lista",
      await page
        .getByRole("status")
        .filter({ hasText: `Listo: ${second.display_name} quedó en` })
        .count(),
      1,
    );
    check("sin salir de la lista", new URL(page.url()).pathname, "/comercios");
    const finished = page.getByText("Todo revisado", { exact: true });
    await finished.waitFor({ timeout: 10_000 }).catch(() => {});
    check("y siendo el último, dice que está todo revisado", await finished.count(), 1);

    // ------------------------------------------- a category of their own
    const own = `Mascotas ${RUN}`;
    const renamed = `Animales ${RUN}`;
    const mine = async () =>
      (await call("/merchants/categories")).categories
        .map((category) => category.label)
        .filter((label) => label.endsWith(RUN));
    await page.getByRole("button", { name: "Tus categorías", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Tus categorías" });
    await sheet.getByRole("button", { name: "Nueva categoría" }).click();
    await sheet.getByRole("textbox").fill(own);
    await page.keyboard.press("Enter");
    await sheet.getByRole("button", { name: `Cambiar el nombre de ${own}` }).waitFor();
    check("una categoría propia se escribe en su hoja", await mine(), [own]);
    await sheet.getByRole("button", { name: `Cambiar el nombre de ${own}` }).click();
    await sheet.getByRole("textbox").fill(renamed);
    await page.keyboard.press("Enter");
    await sheet
      .getByRole("button", { name: `Cambiar el nombre de ${renamed}` })
      .waitFor();
    check("se le cambia el nombre ahí mismo", await mine(), [renamed]);
    await sheet.getByRole("button", { name: `Borrar ${renamed}` }).click();
    check("borrarla pregunta antes", await mine(), [renamed]);
    await sheet.getByRole("button", { name: /^Sí, / }).click();
    check(
      "y al aceptar, se borra",
      await until(mine, (left) => !left.length, 10_000),
      [],
    );
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "detached" });

    // --------------------------------------------------- a merchant's page
    await page.goto(`${WEB}/comercios/${first.id}`, { waitUntil: "networkidle" });
    const title = page.getByRole("heading", { level: 1 });
    const name = `Mi súper ${RUN}`;
    await page.getByLabel("Nombre", { exact: true }).fill(name);
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Guardado." }).waitFor();
    check("el nombre nuevo queda en el título", await title.innerText(), name);

    await page.getByRole("button", { name: /^Fusionar con otro comercio/ }).click();
    await choose(page, page, "¿Cuál es el mismo negocio que este?", {
      label: second.display_name,
    });
    await page.getByRole("button", { name: "Fusionar", exact: true }).click();
    const question = page.getByText(`¿Fusionar «${second.display_name}» con este?`);
    await question.waitFor();
    check(
      "fusionar pregunta antes, y no ha hecho nada",
      (await call(`/merchants/${first.id}`)).alias_count,
      1,
    );
    await page.getByRole("button", { name: "Sí, fusionarlos" }).click();
    const merged = page
      .getByRole("status")
      .filter({ hasText: `${second.display_name} ya es parte de ${name}` });
    await merged.waitFor();
    check(
      "al aceptar, el otro pasa a ser parte de este",
      (await call(`/merchants/${first.id}`)).alias_count,
      2,
    );

    await page.getByRole("button", { name: /^Cómo llega su nombre/ }).click();
    await page.getByRole("button", { name: "No es de este comercio" }).last().click();
    await page.getByRole("button", { name: "Sacarla a comercio propio" }).click();
    await page.getByRole("status").filter({ hasText: "un comercio aparte" }).waitFor();
    check(
      "sacar una forma la quita de aquí",
      (await call(`/merchants/${first.id}`)).alias_count,
      1,
    );
    check("y lo dicho de la fusión se retira", await merged.count(), 0);
    await page.getByRole("link", { name: /^Ver / }).last().click();
    await page.waitForURL((url) => url.pathname !== `/comercios/${first.id}`);
    check(
      "su enlace lleva al comercio nuevo",
      new URL(page.url()).pathname.startsWith("/comercios/"),
      true,
    );
    check("cuya pantalla no se va de lado a 390 px", await sideways(page), false);
    await page.goto(`${WEB}/comercios`, { waitUntil: "networkidle" });

    check("a 390 px Comercios no se va de lado", await sideways(page), false);
    await page.setViewportSize({ width: 320, height: 640 });
    check("ni a 320 px", await sideways(page), false);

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
      ? "\ne2e comercios: todo bien. La cola, las categorías y la ficha de un comercio."
      : `\ne2e comercios: ${failures} problema(s).`,
  );
  process.exitCode = failures === 0 ? 0 : 1;
}

await main();
