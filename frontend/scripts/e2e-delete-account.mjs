/**
 * Delete an account from «Configuración», in a real browser.
 *
 *   just up             # emulator, seeded data, API and workers
 *   just web            # the frontend, in another terminal
 *   just e2e-borrar-cuenta
 *
 * Two people of this run's own, both with an account, a movement and mail from
 * their bank. Only one of them leaves.
 *
 * 1. **The card says the truth before asking**: folded, it is one line; open,
 *    what goes, what stays longer, that it cannot be undone, and that the
 *    export carries movements only.
 * 2. **A wrong password deletes nothing** and says so under its box.
 * 3. **The export works first**, from the link on the card.
 * 4. **Deleting ends at the door**, which says what is left to do in Gmail.
 *    This browser forgets that person and only that person.
 * 5. **There is no way back in**, before or after the sweep: not with the
 *    password, not with the session that was open.
 * 6. **The sweep takes everything**: two passes, late mail to the old address,
 *    and the same address registers again as somebody new, with nothing.
 * 7. **The other person** reads exactly what they read before.
 *
 * Deleting mails the steps left, and that is sent by the API, out of this
 * browser's reach. Where the local configuration has a mailbox to send from,
 * start the stack with `IDENTITY_MAIL_FROM_ADDRESS= just up`: the message is
 * then written to the log instead.
 */

import { execFile } from "node:child_process";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { chromium } from "playwright";

const WEB = process.env.FINFLOW_WEB_URL ?? "http://localhost:5173";
const API = process.env.FINFLOW_API_URL ?? "http://localhost:8000";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const RUN = Date.now().toString(36);
const LEAVES = `e2e-se-va-${RUN}@finflow.local`;
const STAYS = `e2e-se-queda-${RUN}@finflow.local`;
const PASSWORD = "una frase larga de prueba";
const BANK_DOMAIN = "an.notificacionesbancolombia.com";
const BANK_SENDER = `alertasynotificaciones@${BANK_DOMAIN}`;
const ARRIVAL_MS = 30_000;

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

/**
 * Awaited, never the blocking version: while that one runs, this process
 * cannot see the API close an idle connection, and the next call dies on it.
 */
const run = promisify(execFile);

async function python(...args) {
  const { stdout } = await run("uv", ["run", "python", ...args], {
    cwd: ROOT,
    env: { ...process.env, ENV_FILE: ".env", PYTHONPATH: "src" },
    encoding: "utf8",
  });
  return stdout.trim();
}

/** Through the use case, not the endpoint: see `scripts/e2e_connect_fixture.py`. */
const person = (email) =>
  python("scripts/e2e_connect_fixture.py", "person", email, "--password", PASSWORD);

/** What the schedule runs in the cloud, `minutes` from now. Never a mailbox. */
const sweep = (minutes) =>
  python(
    "-m",
    "personal_finance.contexts.identity.presentation.cli.run_account_erasures",
    "--minutes-later",
    String(minutes),
  );

const caller =
  (token) =>
  async (path, init = {}) => {
    const response = await fetch(`${API}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    });
    if (!response.ok) throw new Error(`${path} → ${response.status}`);
    return response.status === 204 ? null : response.json();
  };

async function login(email) {
  const response = await fetch(`${API}/identity/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  return response.status;
}

/** A bank alert, through the local testing webhook. Local only, by design. */
async function deliver(address, body) {
  const response = await fetch(`${API}/ingestion/bank-notifications`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      recipient: address,
      message_id: `<e2e-borrar-${RUN}-${Math.random().toString(36).slice(2)}@finflow.local>`,
      sender: BANK_SENDER,
      subject: "Notificación de compra",
      raw_content: body,
    }),
  });
  return response.status;
}

async function until(read, done) {
  const deadline = Date.now() + ARRIVAL_MS;
  for (;;) {
    const value = await read();
    if (done(value) || Date.now() > deadline) return value;
    await new Promise((next) => setTimeout(next, 1_000));
  }
}

const sideways = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

const rows = async (call) =>
  (await call("/financial/transactions?limit=50")).transactions;

/** Both movements in, and the merchant worker done with them too. */
const settled = (all) => all.length === 2 && all.every((row) => row.merchant);

/** An account, a movement by hand, and one that came in the bank's mail. */
async function usesIt(call) {
  await call("/financial/accounts", {
    method: "POST",
    body: JSON.stringify({
      name: "Ahorro",
      kind: "savings",
      bank: "bancolombia",
      currency: "COP",
      opening_balance: "1000000",
    }),
  });
  await call("/financial/transactions", {
    method: "POST",
    body: JSON.stringify({
      direction: "outgoing",
      amount: "12345",
      currency: "COP",
      occurred_at: Math.floor(Date.now() / 1000) - 60,
      counterparty: "Almuerzo de prueba",
      category: "restaurants",
    }),
  });
  await call("/identity/inbox", {
    method: "PATCH",
    body: JSON.stringify({ allowed_domains: [BANK_DOMAIN], allowed_addresses: [] }),
  });
  const { address } = await call("/ingestion/setup");
  await deliver(
    address,
    "Bancolombia: Compraste $45.000 en EXITO SUPERINTER CALI con tu T.Cred *1234, el 08/10/2026 a las 10:15",
  );
  const arrived = await until(() => rows(call), settled);
  if (!settled(arrived)) throw new Error("el correo del banco no llegó");
  return address;
}

/** Everything the other person can read, to compare before and after. */
const everything = async (call) => ({
  me: await call("/identity/me"),
  accounts: await call("/financial/accounts"),
  transactions: await rows(call),
  merchants: await call("/merchants?limit=50"),
  setup: await call("/ingestion/setup"),
  channels: await call("/alerts/channels"),
});

const storedKeys = (page, userId) =>
  page.evaluate(
    (id) =>
      [window.localStorage, window.sessionStorage].flatMap((storage) =>
        Object.keys(storage).filter(
          (key) => key.endsWith(`.${id}`) || key === "finflow.session",
        ),
      ),
    userId,
  );

async function theCard(page, call) {
  await page.goto(`${WEB}/configuracion`, { waitUntil: "networkidle" });
  const fold = page.getByRole("button", { name: /^Borrar mi cuenta Qué se borra/ });
  const password = page.getByLabel("Tu contraseña", { exact: true });
  const submit = page.getByRole("button", { name: "Borrar mi cuenta para siempre" });
  check(
    "llega plegado: ni contraseña ni botón a la vista",
    [await fold.getAttribute("aria-expanded"), await submit.isVisible()],
    ["false", false],
  );

  await fold.click();
  await password.waitFor();
  const text = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  check(
    "dice que no se deshace, qué tarda más y qué trae el archivo",
    [
      "No se puede deshacer.",
      "Te enviaremos un correo",
      "hasta 35 días",
      "Los mensajes que ya te mandamos a Telegram",
      "El archivo trae solo eso",
    ].map((said) => text.includes(said)),
    [true, true, true, true, true],
  );
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    check(`a ${width} px no se va de lado`, await sideways(page), false);
  }
  await page.setViewportSize({ width: 390, height: 844 });

  await submit.click();
  await page.getByText("Escribe tu contraseña.").waitFor();
  await password.fill("esta no es la clave");
  await submit.click();
  await page.getByText("Esa no es tu contraseña.").waitFor();
  check(
    "con la contraseña mal, el foco vuelve a ella y no se borra nada",
    [
      await page.evaluate(() => document.activeElement?.labels?.[0]?.textContent),
      new URL(page.url()).pathname,
      (await rows(call)).length,
      await login(LEAVES),
    ],
    ["Tu contraseña", "/configuracion", 2, 200],
  );

  await fold.click();
  await submit.waitFor({ state: "hidden" });
  await fold.click();
  await password.waitFor();
  check("al plegarlo se olvida lo escrito", await password.inputValue(), "");
}

async function exportFirst(page) {
  await page.getByRole("link", { name: "exporta tus movimientos" }).click();
  await page.waitForURL(/\/transacciones/);
  await page.getByRole("button", { name: "Exportar" }).click();
  const dialog = page.getByRole("dialog", { name: "Exportar movimientos" });
  await dialog.getByRole("button", { name: "Todo", exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 15_000 }),
    dialog.getByRole("button", { name: /^Descargar/ }).click(),
  ]);
  check("se puede exportar antes", await download.failure(), null);
}

async function leave(page, userId, otherId) {
  await page.evaluate(
    ([mine, theirs]) => {
      window.localStorage.setItem(`finflow.reports.${mine}`, "{}");
      window.sessionStorage.setItem(`finflow.help-rang.${mine}`, "1");
      window.localStorage.setItem(`finflow.reports.${theirs}`, "{}");
    },
    [userId, otherId],
  );
  await page.goto(`${WEB}/configuracion`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /^Borrar mi cuenta Qué se borra/ }).click();
  await page.getByLabel("Tu contraseña", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Borrar mi cuenta para siempre" }).click();
  await page.waitForURL(/\/login/);

  const notice = page.getByRole("status").filter({ hasText: "Tu cuenta está cerrada" });
  await notice.waitFor();
  const said = (await notice.innerText()).replace(/\s+/g, " ");
  check(
    "la entrada dice cuánto tarda y que falta quitar el reenvío",
    ["unos 30 minutos", "quita el reenvío en tu Gmail"].map((part) =>
      said.includes(part),
    ),
    [true, true],
  );
  for (const width of [1280, 320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    check(`y a ${width} px no se va de lado`, await sideways(page), false);
  }
  check("este navegador ya no guarda nada suyo", await storedKeys(page, userId), []);
  check("y conserva lo de la otra persona", await storedKeys(page, otherId), [
    `finflow.reports.${otherId}`,
  ]);

  await page.getByLabel("Correo", { exact: true }).fill(LEAVES);
  await page.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await page.getByText("Correo o contraseña incorrectos").waitFor();
  check("no puede volver a entrar", new URL(page.url()).pathname, "/login");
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

  const token = await person(LEAVES);
  const call = caller(token);
  const otherCall = caller(await person(STAYS));
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: "es-CO",
    timezoneId: "America/Bogota",
    reducedMotion: "reduce",
    acceptDownloads: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(`error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    // The wrong password, the closed door, and what an empty account answers.
    if (/\b(401|403|404)\b/.test(message.text())) return;
    problems.push(`console: ${message.text()}`);
  });

  try {
    const [address] = await Promise.all([usesIt(call), usesIt(otherCall)]);
    const before = await everything(otherCall);
    const { user_id: userId } = await call("/identity/me");
    const otherId = before.me.user_id;

    await page.goto(`${WEB}/login`, { waitUntil: "networkidle" });
    await page.getByLabel("Correo", { exact: true }).fill(LEAVES);
    await page.getByLabel("Contraseña", { exact: true }).fill(PASSWORD);
    await page.locator('form button[type="submit"]').click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"));
    await page.evaluate((id) => {
      window.localStorage.setItem(
        `finflow.onboarding.${id}`,
        JSON.stringify({ welcomeSeen: true, introSeen: true, readyCelebrated: true }),
      );
    }, userId);

    await theCard(page, call);
    await exportFirst(page);
    await leave(page, userId, otherId);

    const session = await fetch(`${API}/identity/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    check("la sesión que estaba abierta ya no sirve", session.status, 401);

    await sweep(0);
    check("entre las dos pasadas tampoco se entra", await login(LEAVES), 401);
    await deliver(
      address,
      "Bancolombia: Compraste $99.000 en TARDE con tu T.Cred *1234, el 08/10/2026 a las 12:00",
    );
    await sweep(11);
    check("ni al terminar", await login(LEAVES), 401);

    const again = caller(await person(LEAVES));
    const reborn = await everything(again);
    check(
      "el mismo correo se registra de nuevo, como otra persona y sin nada",
      [
        reborn.me.user_id !== userId,
        reborn.accounts.accounts.length,
        reborn.transactions.length,
        reborn.merchants.merchants.length,
        reborn.setup.address !== address,
        reborn.channels.channels.length,
      ],
      [true, 0, 0, 0, true, 0],
    );

    check("la otra persona conserva todo igual", await everything(otherCall), before);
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
      ? "\ne2e borrar cuenta: todo bien. Una persona se fue y la otra no lo notó."
      : `\ne2e borrar cuenta: ${failures} problema(s).`,
  );
  process.exitCode = failures === 0 ? 0 : 1;
}

await main();
