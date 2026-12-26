/**
 * Drive a movement's detail in a real browser, and check what is behind it.
 *
 *   just up                  # emulator, seeded data, API and workers
 *   just web                 # the frontend, in another terminal
 *   just e2e-transacciones   # this
 *
 * What UX-07 changed is what a movement with no account and a movement in the
 * wrong category let somebody do from where they noticed it:
 *
 * 1. **«Cómo funciona» waits to be asked.** Closed on the first visit too; a
 *    dot and one ring say it is there, the ring never twice, and opening it
 *    moves nothing underneath and ends the hint for good.
 * 2. **«Sin asignar» says the remedy.** The list explains it when filtered on
 *    it; the detail offers exactly the accounts the API would accept — open,
 *    same currency — and nothing else.
 * 3. **Assigning moves that account's balance, and only by that amount**,
 *    read from the API before and after rather than from the screen.
 * 4. **The category changes the merchant**, as the screen says it will: the
 *    merchant itself is re-read from `/merchants/{id}`. A merchant in review
 *    is answered from the movement too — «Está bien» confirms it in place.
 * 5. **The redundant «Estado» row is gone**, the page does not scroll
 *    sideways on a phone, and nothing is logged as an error.
 * 6. **The list answers like the API**: a month's totals are `/summary`'s,
 *    «Gastos» leaves transfers out, «Traslados» lists only them, «Más grandes»
 *    starts where the API's ranking does, and a row opens its own movement.
 * 7. **A filter marks itself at once**, before the API has answered, and the
 *    list it is leaving says it is on its way out.
 * 8. **Writing one and erasing it**: what is missing is said on its field, the
 *    list points at the new row, «Mejor no» erases nothing, and the row is gone
 *    from the list that says it was erased.
 *
 * It cleans up after itself, including when an assertion fails: the movement
 * is erased (which gives the account its money back, and that is checked) and
 * the merchant goes back to its first category. The merchant itself stays —
 * there is no endpoint to remove one — under a name only this suite writes,
 * so every run reuses the same one.
 */

import process from "node:process";
import { chromium } from "playwright";

const WEB = process.env.FINFLOW_WEB_URL ?? "http://localhost:5173";
const API = process.env.FINFLOW_API_URL ?? "http://localhost:8000";
const DEMO_EMAIL = process.env.FINFLOW_DEMO_EMAIL ?? "demo@finflow.local";
const DEMO_PASSWORD = process.env.FINFLOW_DEMO_PASSWORD ?? "una frase larga de verdad";

/** Never a real merchant's name; the sweep at the end finds it by this. */
const COUNTERPARTY = "E2E Movimiento Sin Cuenta";
const AMOUNT = 12345;
const FIRST_CATEGORY = "education";
const NEXT_CATEGORY = "restaurants";
const NEXT_LABEL = "Restaurantes";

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

/** The API, as the signed-in person — the same token the page is using. */
function client(token) {
  return async (path, init = {}) => {
    const response = await fetch(`${API}${path}`, {
      ...init,
      headers: {
        Authorization: token,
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

async function signIn(page) {
  await page.goto(`${WEB}/login`, { waitUntil: "domcontentloaded" });
  await page.getByLabel("Correo").fill(DEMO_EMAIL);
  await page.getByLabel("Contraseña").fill(DEMO_PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), {
    timeout: 15_000,
  });

  const raw = await page.evaluate(() => window.localStorage.getItem("finflow.session"));

  if (raw === null) throw new Error("Entró pero no dejó sesión en el navegador");

  const { accessToken } = JSON.parse(raw);

  return accessToken.startsWith("Bearer ") ? accessToken : `Bearer ${accessToken}`;
}

/** Shut the onboarding modals — they are modal and swallow every click. */
async function dismissOnboarding(page) {
  await page.evaluate(() => {
    const raw = window.localStorage.getItem("finflow.session");
    if (raw === null) return;

    const { userId } = JSON.parse(raw);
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
  });
}

/**
 * What `read` returns once it equals `expected`, or what it returns after five
 * seconds. The URL changes before the list re-renders, so a reading taken at
 * once can still be the previous list's.
 */
async function settlesOn(read, expected) {
  const until = Date.now() + 5_000;
  let value = await read();
  while (value !== expected && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    value = await read();
  }
  return value;
}

async function noSidewaysScroll(page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1,
  );
}

/** Erase what an earlier run may have left, by the name only this suite uses. */
async function sweep(call) {
  const left = await call(
    `/financial/transactions?search=${encodeURIComponent(COUNTERPARTY)}`,
  );

  for (const movement of left.transactions ?? []) {
    await call(`/financial/transactions/${movement.id}`, { method: "DELETE" });
  }
}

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
          "  just up     # emulador, datos de prueba y la API\n" +
          "  just web    # el frontend, en otra terminal",
      );
      process.exitCode = 1;

      return;
    }
  }

  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: "es-CO",
    timezoneId: "America/Bogota",
    reducedMotion: "reduce",
  });
  const page = await context.newPage();

  const problems = [];
  page.on("pageerror", (error) => problems.push(`error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    // The dashboard asks for two 404s on purpose («no hay plan declarado»).
    if (message.text().includes("404 (Not Found)")) return;

    problems.push(`console: ${message.text()}`);
  });

  let call;
  let movementId = null;
  let merchantId = null;

  try {
    const token = await signIn(page);
    call = client(token);
    await dismissOnboarding(page);
    await sweep(call);

    // ---------------------------------------------- «Cómo funciona», on request
    // With motion on, which is what the ring needs; the rest runs without.
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.addInitScript(() => {
      window.rings = 0;
      document.addEventListener("animationstart", (event) => {
        if (event.animationName === "hint-ring") window.rings += 1;
      });
    });
    const rings = () => page.evaluate(() => window.rings);
    const help = page.getByRole("dialog", { name: "Cómo funciona" });
    const ask = page.getByRole("button", { name: /^Cómo funciona/ });
    const unread = page.locator("[data-help-dot]");
    const titleAt = () =>
      page
        .getByRole("heading", { level: 1 })
        .evaluate((element) => element.getBoundingClientRect().y);

    await page.goto(`${WEB}/transacciones`, { waitUntil: "networkidle" });
    check("la primera visita no abre «Cómo funciona»", await help.count(), 0);
    check("un punto dice que está sin leer", await unread.count(), 1);
    check("con palabras también", await ask.textContent(), "Cómo funciona, sin leer");
    check("y un anillo lo señala", await settlesOn(rings, 1), 1);

    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(2_500);
    check("el anillo no se repite al recargar", await rings(), 0);

    const restingAt = await titleAt();
    await ask.click();
    await help.waitFor();
    check("el botón la abre", await help.getByRole("listitem").count(), 3);
    check("sin mover el contenido", await titleAt(), restingAt);

    await page.keyboard.press("Escape");
    await help.waitFor({ state: "detached" });
    check(
      "al cerrarla, el foco vuelve al botón",
      await ask.evaluate((element) => element === document.activeElement),
      true,
    );
    await page.reload({ waitUntil: "networkidle" });
    check("y leída una vez, el punto no vuelve", await unread.count(), 0);

    // Another screen may write the same filters in another order. The list has
    // arrived all the same, so it may not stay dimmed as if it were on its way.
    await page.goto(`${WEB}/transacciones?to=2099-12-31&from=2000-01-01`, {
      waitUntil: "networkidle",
    });
    check(
      "una lista que ya llegó no sigue atenuada",
      await page.locator('main [aria-busy="true"]').count(),
      0,
    );
    await page.emulateMedia({ reducedMotion: "reduce" });

    // ---------------------------------------------- a movement with no account
    const created = await call("/financial/transactions", {
      method: "POST",
      body: JSON.stringify({
        direction: "outgoing",
        amount: String(AMOUNT),
        occurred_at: Math.floor(Date.now() / 1000) - 60,
        counterparty: COUNTERPARTY,
        currency: "COP",
        account_id: null,
        bank: "",
        note: null,
        category: FIRST_CATEGORY,
      }),
    });
    movementId = created.id;
    const fresh = await call(`/financial/transactions/${movementId}`);
    merchantId = fresh.merchant?.id ?? null;
    check("el movimiento nace sin cuenta", fresh.account_id, null);
    check("y con su comercio", merchantId !== null, true);
    if (merchantId) {
      // A run that died half-way may have left the merchant elsewhere.
      await call(`/merchants/${merchantId}`, {
        method: "PATCH",
        body: JSON.stringify({ category: FIRST_CATEGORY }),
      });
    }

    await page.goto(`${WEB}/transacciones?unassigned=true`, {
      waitUntil: "networkidle",
    });
    check(
      "filtrando «Sin asignar», la lista explica cómo se resuelve",
      await page.getByText("Llegaron sin saber de qué cuenta son").isVisible(),
      true,
    );

    // -------------------------------------------------------------- the detail
    await page.goto(`${WEB}/transacciones/${movementId}`, { waitUntil: "networkidle" });
    check(
      "la fila «Estado», que repetía «Cuenta», ya no está",
      await page.getByText("Estado", { exact: true }).count(),
      0,
    );
    check(
      "el aviso de «sin asignar» está",
      await page.getByText("No está en ninguna cuenta").isVisible(),
      true,
    );

    const accounts = await call("/financial/accounts?scope=all");
    const acceptable = accounts.accounts.filter(
      (account) => account.closed_at === null && account.currency === "COP",
    );
    await page.getByRole("combobox", { name: "Asignar a", exact: true }).click();
    const assignList = page.getByRole("listbox", { name: "Asignar a", exact: true });
    const offered = (await assignList.getByRole("option").allTextContents()).filter(
      (label) => label !== "Elige una cuenta",
    );
    check(
      "ofrece exactamente las cuentas abiertas en su moneda",
      [...offered].sort(),
      acceptable.map((account) => account.name).sort(),
    );

    const target = acceptable.find((account) => account.category === "asset");
    if (!target) throw new Error("El seed no tiene una cuenta de activos en COP");
    const before = Number(target.balance);

    await assignList.getByRole("option", { name: target.name, exact: true }).click();
    await page.getByRole("button", { name: "Asignar", exact: true }).click();
    await page.getByText(`Quedó en ${target.name}`).waitFor({ timeout: 10_000 });

    const assigned = await call(`/financial/transactions/${movementId}`);
    check("la API lo tiene en esa cuenta", assigned.account_id, target.id);
    const after = await call(`/financial/accounts/${target.id}`);
    check(
      "y el saldo bajó exactamente lo del movimiento",
      Number(after.balance),
      before - AMOUNT,
    );
    check(
      "el aviso se fue, porque ya no aplica",
      await page.getByText("No está en ninguna cuenta").count(),
      0,
    );

    // ------------------------------------------------------- the category
    await page.getByRole("button", { name: /Educación/ }).click();
    await choose(page, page, "Categoría", { value: NEXT_CATEGORY });
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await page
      .getByText(`${COUNTERPARTY} ahora es ${NEXT_LABEL}`, { exact: false })
      .waitFor({ timeout: 10_000 });

    const merchant = await call(`/merchants/${merchantId}`);
    check("la categoría quedó en el comercio", merchant.category, NEXT_CATEGORY);
    check(
      "y la fila la muestra",
      await page.getByRole("button", { name: new RegExp(NEXT_LABEL) }).isVisible(),
      true,
    );

    // ---------------------------------------- a merchant Finflow guessed
    // Reviewing cannot be undone, so the seeded queue is left alone: the
    // movement is *shown* as in review — its read answered with the flag on —
    // while «Está bien» reaches the real endpoint, which is what is checked.
    let confirmed = false;
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        request.url().endsWith(`/merchants/${merchantId}/confirm`)
      ) {
        confirmed = true;
      }
    });
    const inReview = `**/financial/transactions/${movementId}`;
    await page.route(inReview, async (route) => {
      if (route.request().method() !== "GET" || confirmed) return route.fallback();
      const response = await route.fetch();
      const body = await response.json();
      if (body.merchant) body.merchant.needs_review = true;
      await route.fulfill({ response, json: body });
    });
    await page.reload({ waitUntil: "networkidle" });
    check(
      "un comercio en revisión se responde desde el movimiento",
      await page.getByText("¿Está bien?", { exact: false }).isVisible(),
      true,
    );
    // The merchant's page is told which movement it came from, so its way
    // back returns here.
    check(
      "y lleva a su comercio para lo demás",
      await page
        .getByRole("link", { name: "Revisar el comercio" })
        .getAttribute("href"),
      `/comercios/${merchantId}?movement=${movementId}`,
    );
    await page.getByRole("button", { name: "Está bien", exact: true }).click();
    await page
      .getByText(`${COUNTERPARTY} quedó revisado`, { exact: false })
      .waitFor({ timeout: 10_000 });
    check("«Está bien» confirmó el comercio en la API", confirmed, true);
    check(
      "y la pregunta se fue",
      await page.getByText("¿Está bien?", { exact: false }).count(),
      0,
    );
    await page.unroute(inReview);

    check(
      "la pantalla no se va de lado en un teléfono",
      await noSidewaysScroll(page),
      true,
    );

    // -------------------------------------------------- and back as it was
    await call(`/financial/transactions/${movementId}`, { method: "DELETE" });
    movementId = null;
    const restored = await call(`/financial/accounts/${target.id}`);
    check(
      "borrado el movimiento, la cuenta recupera su saldo",
      Number(restored.balance),
      before,
    );

    // ------------------------------------------------------------ the list
    // The tabs, the month totals, the largest-first order and a row opening
    // its detail, each checked against what the API says rather than the
    // screen against itself.
    const rowLinks = page.locator('main li > a[href^="/transacciones/"]');
    await page.goto(`${WEB}/transacciones`, { waitUntil: "networkidle" });

    const firstRow = await call("/financial/transactions?limit=1");
    const firstMovement = firstRow.transactions[0];
    if (firstMovement) {
      const month = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Bogota",
        year: "numeric",
        month: "2-digit",
      })
        .format(new Date(firstMovement.occurred_at * 1000))
        .slice(0, 7);
      const summary = await call("/financial/summary?group_by=month");
      const totals = summary.groups
        .find((group) => group.key === month)
        ?.totals.find((entry) => entry.currency === firstMovement.currency);
      const shown = await page.locator("main section").first().textContent();
      const grouped = (amount) =>
        new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(
          Math.trunc(Number(amount)),
        );
      check(
        "el mes dice lo que entró y salió, igual que /summary",
        totals !== undefined &&
          shown.includes(`Entró`) &&
          shown.includes(grouped(totals.incoming)) &&
          shown.includes(grouped(totals.outgoing)),
        true,
      );
    }

    await choose(page, page, "Tipo", { label: "Gastos" });
    await page.waitForURL((url) => url.searchParams.get("direction") === "outgoing");
    check(
      "«Gastos» deja fuera los traslados",
      new URL(page.url()).searchParams.get("transfers"),
      "exclude",
    );

    await choose(page, page, "Tipo", { label: "Traslados" });
    await page.waitForURL((url) => url.searchParams.get("transfers") === "only");
    await page.waitForLoadState("networkidle");
    const transfers = await call("/financial/transactions?transfers=only&limit=25");
    const settled = await settlesOn(
      () => rowLinks.count(),
      transfers.transactions.length,
    );
    check(
      "«Traslados» lista solo los traslados",
      settled,
      transfers.transactions.length,
    );
    check(
      "y ninguno sin su etiqueta de traslado",
      await page.locator("main li").filter({ hasText: "Traslado" }).count(),
      transfers.transactions.length,
    );

    await choose(page, page, "Tipo", { label: "Todos los tipos" });
    await page.waitForURL((url) => !url.searchParams.has("transfers"));
    const thisMonth = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Bogota",
      year: "numeric",
      month: "2-digit",
    })
      .format(new Date())
      .slice(0, 7);
    await choose(page, page, "Mes", { value: thisMonth });
    await page.waitForURL((url) => url.searchParams.has("from"));
    const chosen = new URL(page.url()).searchParams;
    check(
      "«Mes» filtra del primer al último día de ese mes",
      [
        chosen.get("from")?.replaceAll('"', ""),
        chosen.get("to")?.replaceAll('"', "").slice(0, 7),
      ],
      [`${thisMonth}-01`, thisMonth],
    );
    await choose(page, page, "Mes", { label: "Todos los meses" });
    await page.waitForURL((url) => !url.searchParams.has("from"));

    await choose(page, page, "Orden", { label: "Más grandes" });
    await page.waitForURL((url) => url.searchParams.get("sort") === "amount");
    await page.waitForLoadState("networkidle");
    const largest = await call(
      `/financial/transactions?sort=amount&currency=${firstMovement?.currency ?? "COP"}&limit=1`,
    );
    const top = `/transacciones/${largest.transactions[0]?.id}`;
    check(
      "«Más grandes» empieza por el más grande de la API",
      await settlesOn(() => rowLinks.first().getAttribute("href"), top),
      top,
    );
    check(
      "la lista no se va de lado en un teléfono",
      await noSidewaysScroll(page),
      true,
    );

    const opened = await rowLinks.first().getAttribute("href");
    await rowLinks.first().click();
    await page.waitForURL((url) => url.pathname === opened);
    check("tocar una fila abre ese movimiento", true, true);
    await page.goBack({ waitUntil: "networkidle" });
    check(
      "y volver deja la lista como estaba",
      new URL(page.url()).searchParams.get("sort"),
      "amount",
    );

    // ------------------------------------------- a filter answers the finger
    await page.goto(`${WEB}/transacciones`, { waitUntil: "networkidle" });
    const listed = (url) => url.pathname === "/financial/transactions";
    let release;
    const held = new Promise((resolve) => {
      release = resolve;
    });
    await page.route(listed, async (route) => {
      await held;
      await route.fallback();
    });
    const loose = page.getByRole("button", { name: "Sin asignar", exact: true });
    const rows = page.getByRole("group", { name: /^Movimientos/ });
    await loose.click();
    check(
      "un filtro se marca sin esperar a la API",
      await settlesOn(() => loose.getAttribute("aria-pressed"), "true"),
      "true",
    );
    check(
      "y la lista que se va lo dice",
      await settlesOn(() => rows.getAttribute("aria-busy"), "true"),
      "true",
    );
    release();
    await page.waitForLoadState("networkidle");
    await page.unroute(listed);

    // ------------------------------------------------- writing and erasing one
    await page.goto(`${WEB}/transacciones/nueva`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    check(
      "lo que falta se dice en su campo",
      await page.locator('main [aria-invalid="true"]').count(),
      2,
    );
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("aria-invalid") === "true",
    );
    await page.getByLabel("Monto").fill("54321,50");
    await page.getByLabel("Descripción").fill(COUNTERPARTY);
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await page.getByText("Quedó registrado.").waitFor({ timeout: 10_000 });
    const written = page.url().split("/").pop();
    check(
      "lo escrito llega con sus centavos",
      Number((await call(`/financial/transactions/${written}`)).amount),
      54321.5,
    );

    await page.getByRole("button", { name: "Transacciones", exact: true }).click();
    await page.waitForURL((url) => url.pathname === "/transacciones");
    const row = page.locator(`main li:has(a[href="/transacciones/${written}"])`);
    await row.waitFor();
    check(
      "la lista señala el que se acaba de escribir",
      await row.evaluate((element) => element.classList.contains("arrived")),
      true,
    );

    await row.getByRole("link").click();
    await page.getByRole("button", { name: "Eliminar movimiento" }).click();
    await page.getByRole("button", { name: "Mejor no" }).click();
    check(
      "«Mejor no» no borra nada",
      (await call(`/financial/transactions/${written}`)).id,
      written,
    );
    await page.getByRole("button", { name: "Eliminar movimiento" }).click();
    await page.getByRole("button", { name: "Sí, eliminarlo" }).click();
    await page.getByText(`Eliminado: ${COUNTERPARTY}`).waitFor({ timeout: 10_000 });
    check("al borrarlo ya no está en la lista", await row.count(), 0);
    check(
      "ni en la API",
      (
        await fetch(`${API}/financial/transactions/${written}`, {
          headers: { Authorization: token },
        })
      ).status,
      404,
    );

    check("la pantalla no registró errores", problems, []);
  } catch (error) {
    failures += 1;
    steps.push(` FALLA ${error.message}`);
  } finally {
    if (call) {
      try {
        if (movementId) {
          await call(`/financial/transactions/${movementId}`, { method: "DELETE" });
        }
        await sweep(call);
        if (merchantId) {
          await call(`/merchants/${merchantId}`, {
            method: "PATCH",
            body: JSON.stringify({ category: FIRST_CATEGORY }),
          });
        }
      } catch {
        note("no pude limpiar del todo — revisa el movimiento y el comercio de prueba");
      }
    }

    await browser.close();
  }

  console.log(steps.join("\n"));
  console.log(
    failures === 0
      ? "\ne2e transacciones: todo bien. «Sin asignar» se resuelve donde se ve, y la categoría cambia en su comercio."
      : `\ne2e transacciones: ${failures} problema(s).`,
  );
  process.exitCode = failures === 0 ? 0 : 1;
}

await main();
