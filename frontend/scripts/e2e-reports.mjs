/**
 * Drive the reports screen in a real browser, and check where a column leads.
 *
 *   just up              # emulator, seeded data, API and workers
 *   just web             # the frontend, in another terminal
 *   just e2e-reportes    # this
 *
 * What the page says is read off the page and checked against the API's own
 * rows, to the peso:
 *
 * 1. **Choosing a month does not leave the screen** — on a phone that tap is
 *    also the one that shows the figures — and offers its movements, which add
 *    up to what the chart says for it.
 * 2. **«Entró y salió» opens both directions** of the month, and nothing else,
 *    and they add up to what went in and out. One block that fails leaves the
 *    others up, and switching the grouping does not move the page.
 * 3. **Each sentence of «Qué cambió» opens its movements** and offers one
 *    thing to do; the estimated close is the sum it shows.
 * 4. **Tapping a category, a merchant or a day filters the whole screen**, and
 *    what it then says is what those movements add up to.
 * 5. Nothing scrolls sideways at 390 or 320 px, and nothing logs an error.
 * 6. **Another month stays that month** through a category's report and on to
 *    Transacciones.
 * 7. **It opens as it was left**: a link, then the last view, then this month;
 *    «Atrás» undoes one change and «Volver a este mes» forgets the view.
 * 8. **A view saved with a name** opens, changes its name and goes away.
 *
 * Read-only: it signs in as the seeded person and changes nothing.
 */

import process from "node:process";
import { chromium } from "playwright";

const WEB = process.env.FINFLOW_WEB_URL ?? "http://localhost:5173";
const API = process.env.FINFLOW_API_URL ?? "http://localhost:8000";
const DEMO_EMAIL = process.env.FINFLOW_DEMO_EMAIL ?? "demo@finflow.local";
const DEMO_PASSWORD = process.env.FINFLOW_DEMO_PASSWORD ?? "una frase larga de verdad";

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
  return async (path) => {
    const response = await fetch(`${API}${path}`, {
      headers: { Authorization: token },
    });
    if (!response.ok) throw new Error(`GET ${path} → ${response.status}`);
    return response.json();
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

  return page.evaluate(() => {
    const { accessToken, userId } = JSON.parse(
      window.localStorage.getItem("finflow.session"),
    );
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
    // «Cómo funciona» is not what this suite reads.
    window.localStorage.setItem(`finflow.help.${userId}`, JSON.stringify(["reportes"]));
    return accessToken.startsWith("Bearer ") ? accessToken : `Bearer ${accessToken}`;
  });
}

const BOGOTA_OFFSET_SECONDS = 5 * 60 * 60;

/** `YYYY-MM` in Bogotá, `offset` months from this one. */
function bogotaMonthKey(offset) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const total = year * 12 + (month - 1) + offset;

  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

/** The last day of a `YYYY-MM` month, two digits. */
function lastDayOf(key) {
  const [year, month] = key.split("-").map(Number);
  return String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, "0");
}

/** A search value, with the quotes the router adds to one that reads as JSON. */
function unquoted(value) {
  return (value ?? "").replace(/^"|"$/g, "");
}

/** A calendar day, as the epoch second it starts in Bogotá. */
function dayStart(day) {
  const [year, month, date] = day.split("-").map(Number);
  return Math.floor(Date.UTC(year, month - 1, date) / 1000) + BOGOTA_OFFSET_SECONDS;
}

/** Every page of a filtered list, summed by direction, in pesos. */
async function sumsOf(call, params) {
  const sums = { incoming: 0, outgoing: 0 };
  for (let offset = 0; ; offset += 100) {
    const page = await call(
      `/financial/transactions?${params}&limit=100&offset=${offset}`,
    );
    for (const movement of page.transactions) {
      if (movement.currency !== "COP") continue;
      sums[movement.direction] += Number(movement.amount);
    }
    if (offset + 100 >= page.total) break;
  }
  return sums;
}

function filtersOf(href) {
  const params = new URL(href, "http://x").searchParams;
  const query = new URLSearchParams();
  query.set("transfers", params.get("transfers") ?? "");
  if (params.get("direction")) query.set("direction", params.get("direction"));
  if (params.get("account")) query.set("account_id", params.get("account"));
  query.set("from", String(dayStart(params.get("from"))));
  query.set("to", String(dayStart(params.get("to")) + 86_400));
  return { params, query: query.toString() };
}

const sideways = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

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
  page.setDefaultTimeout(10_000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(`error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (message.text().includes("404 (Not Found)")) return;
    // The one block this suite takes down on purpose.
    if (message.text().includes("503 (Service Unavailable)")) return;
    problems.push(`console: ${message.text()}`);
  });

  try {
    const call = client(await signIn(page));

    const pesosIn = (text) =>
      [...text.matchAll(/\$\s*([\d.]+)/g)].map((found) =>
        Number(found[1].replaceAll(".", "")),
      );

    // ---------------------------------- a month of the chart, and its movements
    await page.goto(`${WEB}/reportes?periodo=6-meses`, { waitUntil: "networkidle" });
    const chart = page.getByRole("slider", { name: "Gasto de cada mes" });
    await chart.focus();
    const count = Number(await chart.getAttribute("aria-valuemax"));
    let best = { at: 0, total: 0 };
    await page.keyboard.press("Home");
    for (let at = 0; at < count; at++) {
      const [total] = pesosIn(await chart.getAttribute("aria-valuetext"));
      if (total > best.total) best = { at, total };
      await page.keyboard.press("ArrowRight");
    }
    note(`mes ${best.at + 1} de ${count}, con ${best.total} pesos`);

    // Now with a finger, on the middle of that column.
    const plot = await chart.boundingBox();
    await page.mouse.click(
      plot.x + (plot.width * (best.at + 0.5)) / count,
      plot.y + plot.height / 2,
    );
    check(
      "elegir un mes no sale de la pantalla",
      new URL(page.url()).pathname,
      "/reportes",
    );
    check(
      "y lo dice en palabras",
      pesosIn(await chart.getAttribute("aria-valuetext"))[0],
      best.total,
    );

    const link = page.getByRole("link", { name: /^Ver los movimientos de / });
    const { params, query } = filtersOf(await link.getAttribute("href"));
    check("ofrece sus movimientos, sin traslados", params.get("transfers"), "exclude");
    const sums = await sumsOf(call, query);
    check(
      "y esas filas suman lo que dice la gráfica",
      [sums.incoming, sums.outgoing],
      [0, best.total],
    );

    await link.click();
    await page.waitForURL((url) => url.pathname === "/transacciones");
    check(
      "tocar el enlace abre la lista de ese mes",
      new URL(page.url()).searchParams.get("from"),
      params.get("from"),
    );
    await page.goBack({ waitUntil: "networkidle" });

    // ------------------------------------------ «Entró»: both directions
    await page.goto(`${WEB}/reportes?periodo=mes`, { waitUntil: "networkidle" });
    const running = page.getByRole("slider", { name: "Gasto acumulado, día por día" });
    const [spentToday] = pesosIn(await running.getAttribute("aria-valuetext"));
    // The last month of «Entró y salió» is this one, and it says both.
    const cash = page.getByRole("slider", { name: "Entró y salió, mes a mes" });
    const [cameIn, wentOut] = pesosIn(await cash.getAttribute("aria-valuetext"));
    check(
      "«Entró y salió» y «¿Cómo voy?» dicen el mismo gasto del mes",
      wentOut,
      spentToday,
    );
    const both = filtersOf(
      await page
        .getByRole("link", { name: /^Ver lo que entró y salió en / })
        .getAttribute("href"),
    );
    check(
      "y abre las dos direcciones del mes, sin traslados",
      [both.params.has("direction"), both.params.get("transfers")],
      [false, "exclude"],
    );
    const month = await sumsOf(call, both.query);
    check(
      "que suman lo que entró y el último punto de la gráfica",
      [month.incoming, month.outgoing],
      [cameIn, spentToday],
    );

    // ----------------------- each block on its own, and the page where it was
    const monthly = (url) => url.searchParams.get("group_by") === "month";
    await page.route(monthly, (route) => route.fulfill({ status: 503, json: {} }));
    await page.goto(`${WEB}/reportes?periodo=mes`, { waitUntil: "domcontentloaded" });
    await page.getByText("No pude traer lo que entró y salió").waitFor();
    check(
      "si un bloque falla, los demás siguen",
      [
        await page.getByRole("heading", { name: "¿Cómo voy?" }).count(),
        await page.getByRole("heading", { name: "En qué se fue" }).count(),
        await page.getByRole("heading", { name: "Qué cambió" }).count(),
      ],
      [1, 1, 1],
    );
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.getByRole("button", { name: "Intentar de nuevo" }).click();
    await cash.waitFor();
    check("y ese se recupera sin recargar", await cash.count(), 1);

    const tabs = page.getByRole("tablist", { name: "Agrupar por" });
    await tabs.evaluate((element) =>
      window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - 200),
    );
    const places = [];
    for (const name of ["Comercio", "Día", "Categoría"]) {
      await tabs.getByRole("tab", { name }).click();
      await page.waitForTimeout(250);
      places.push(Math.round((await tabs.boundingBox()).y));
    }
    check(
      "cambiar entre categoría, comercio y día no mueve la página",
      places.every((place) => Math.abs(place - 200) <= 1),
      true,
    );

    // ------------------------------ the estimate, and one sentence of changes
    const closing = page.getByRole("button", { name: /^Cierre estimado/ });
    if ((await closing.count()) > 0) {
      await closing.click();
      const panel = page.locator(
        `[id="${await closing.getAttribute("aria-controls")}"]`,
      );
      const parts = pesosIn(await panel.locator("dl").innerText());
      const said = parts.pop();
      check(
        "el cierre estimado es la suma que muestra",
        Math.abs(parts.reduce((sum, part) => sum + part, 0) - said) <= parts.length,
        true,
      );
    } else {
      note("sin cierre estimado: faltan días o un mes completo antes");
    }
    const sentence = page.getByRole("button", { name: /(más|menos) que en / }).first();
    if ((await sentence.count()) > 0) {
      await sentence.click();
      const panel = page.locator(
        `[id="${await sentence.getAttribute("aria-controls")}"]`,
      );
      await panel.getByRole("listitem").first().waitFor();
      check(
        "una frase de «Qué cambió» abre sus movimientos",
        (await panel.getByRole("listitem").count()) > 0,
        true,
      );
    } else {
      note("nada importante cambió este mes");
    }

    check("a 390 px Reportes no se va de lado", await sideways(page), false);
    await page.setViewportSize({ width: 320, height: 640 });
    check("ni a 320 px", await sideways(page), false);

    // ------------------------ another month, through a category, to the list
    // Both links used to open the running month whatever Reportes showed, so
    // somebody reading last month landed on this month's movements.
    await page.setViewportSize({ width: 390, height: 844 });
    const lastMonth = bogotaMonthKey(-1);
    // The seeded person's last month has no merchant, so nothing in it opens a
    // category's report. The page is told it was groceries; the way there and
    // on to the list is what is checked.
    const grouped = (url) => url.searchParams.get("group_by") === "category";
    await page.route(grouped, async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      for (const group of body.groups) group.key ??= "groceries";
      await route.fulfill({ response, json: body });
    });
    await page.goto(`${WEB}/reportes?periodo=mes-pasado`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /^Mercado / }).click();
    await page.getByRole("link", { name: "Abrir su reporte" }).click();
    await page.waitForURL((url) => url.pathname === "/reportes/categoria");
    await page.unrouteAll({ behavior: "ignoreErrors" });
    check(
      "una categoría abre el mes que Reportes estaba mostrando",
      unquoted(new URL(page.url()).searchParams.get("mes")),
      lastMonth,
    );

    await page.getByRole("link", { name: "Ver en Transacciones" }).click();
    await page.waitForURL((url) => url.pathname === "/transacciones");
    const listed = new URL(page.url()).searchParams;
    check(
      "y «Ver en Transacciones» lista ese mes, no el actual",
      [unquoted(listed.get("from")), unquoted(listed.get("to"))],
      [`${lastMonth}-01`, `${lastMonth}-${lastDayOf(lastMonth)}`],
    );

    // ------------------------------------ how it was left, and the way back
    const search = () => Object.fromEntries(new URL(page.url()).searchParams);
    const settled = async () => {
      await page.waitForLoadState("networkidle");
      await page.waitForFunction(
        () => document.querySelector('main [aria-busy="true"]') === null,
      );
    };
    const period = page.getByRole("combobox", { name: "Periodo" });
    const choosePeriod = async (name) => {
      await period.click();
      await page.getByRole("option", { name, exact: true }).click();
      await settled();
    };
    const back = page.getByRole("button", { name: "Volver a este mes" });

    await page.goto(`${WEB}/reportes?periodo=mes`, { waitUntil: "networkidle" });
    check("en la vista inicial no hay a dónde volver", await back.isDisabled(), true);
    await choosePeriod("3 meses");
    await choosePeriod("6 meses");
    check("el periodo queda en la dirección", search().periodo, "6-meses");
    await page.goBack();
    await page.waitForURL((url) => url.searchParams.get("periodo") === "3-meses");
    check("«Atrás» deshace el último cambio", await period.innerText(), "3 meses");
    await settled();

    // -------------------- one category, one merchant, one day: the whole screen
    await page.goto(`${WEB}/reportes?periodo=mes`, { waitUntil: "networkidle" });
    const applied = page.getByRole("region", { name: "Filtros puestos" });
    const rows = page.locator("li[data-flip] button");
    // What the chart says at its last day, against the API's own rows.
    const matches = async (what) => {
      await settled();
      const text = await running.getAttribute("aria-valuetext");
      const now = search();
      const query = new URLSearchParams({
        transfers: "exclude",
        direction: "outgoing",
        from: String(dayStart(`${bogotaMonthKey(0)}-01`)),
        to: String(
          dayStart(`${bogotaMonthKey(0)}-${lastDayOf(bogotaMonthKey(0))}`) + 86_400,
        ),
      });
      if (now.categoria) query.set("category", now.categoria);
      if (now.comercio) query.set("merchant_id", now.comercio);
      const sums = await sumsOf(call, query.toString());
      check(what, pesosIn(text)[0], sums.outgoing);
    };
    await matches("la gráfica del mes suma lo que suman sus movimientos");

    const category = (await rows.first().innerText()).split("\n")[0];
    await rows.first().click();
    await applied.waitFor();
    check(
      "tocar una categoría filtra la pantalla y pasa a sus comercios",
      [Boolean(search().categoria), search().por],
      [true, "comercio"],
    );
    check(
      "el filtro queda a la vista, por su nombre",
      await applied
        .getByRole("button", { name: `Quitar el filtro ${category}` })
        .count(),
      1,
    );
    await matches("y la gráfica es solo de esa categoría");

    await rows.first().click();
    await page.waitForURL((url) => url.searchParams.has("comercio"));
    await matches("tocar un comercio filtra también por él");

    const picked = page
      .getByRole("group", { name: "Gasto por día" })
      .getByRole("button", { pressed: true });
    const [ofTheDay] = pesosIn(await picked.getAttribute("aria-label"));
    await page.getByRole("button", { name: "Ver solo este día" }).click();
    await page.waitForURL((url) => url.searchParams.has("dia"));
    await settled();
    check(
      "un día toma la cifra y la gráfica sigue mostrando el mes",
      pesosIn(await page.locator("main h2 + p").first().innerText())[0],
      ofTheDay,
    );
    await page.goBack();
    await page.waitForURL((url) => !url.searchParams.has("dia"));
    await settled();
    check("«Atrás» quita el día", await applied.getByRole("button").count(), 2);
    await applied.getByRole("button").first().click();
    await page.waitForURL((url) => !url.searchParams.has("categoria"));
    await settled();
    check("la «x» quita solo ese filtro", await applied.getByRole("button").count(), 1);

    await page.goto(`${WEB}/reportes?periodo=3-meses`, { waitUntil: "networkidle" });
    await rows.first().click();
    await page.getByRole("link", { name: "Abrir su reporte" }).click();
    await page.waitForURL((url) => url.pathname === "/reportes/categoria");
    check(
      "«Abrir su reporte» lo abre con el mismo periodo",
      [Boolean(search().c), search().periodo],
      [true, "3-meses"],
    );
    await settled();
    const chosenCategory = search().c;

    // Arriving with nothing in the address opens the last view, in its place.
    await page.goto(`${WEB}/cuentas`, { waitUntil: "networkidle" });
    const entries = await page.evaluate(() => history.length);
    const opened = [];
    const watch = (response) => {
      if (response.url().includes("/financial/summary")) opened.push(response.url());
    };
    page.on("response", watch);
    await page.evaluate(() => {
      history.pushState({}, "", "/reportes");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.waitForURL((url) => url.searchParams.get("periodo") === "3-meses");
    await settled();
    page.off("response", watch);
    check("al volver, abre como quedó", await period.innerText(), "3 meses");
    check(
      "sin sumar un paso al historial",
      (await page.evaluate(() => history.length)) - entries,
      1,
    );
    const kept = await page.evaluate(() =>
      Object.entries(localStorage).filter(([key]) =>
        key.startsWith("finflow.reports."),
      ),
    );
    check(
      "guarda la elección, por persona, y ningún monto",
      kept.length === 1 && JSON.parse(kept[0][1]),
      { periodo: "3-meses", por: "comercio", categoria: chosenCategory },
    );

    await page.goto(`${WEB}/reportes?periodo=mes-pasado`, { waitUntil: "networkidle" });
    check("un enlace manda sobre lo guardado", await period.innerText(), "Mes pasado");

    await page.goto(
      `${WEB}/reportes?periodo=siglo&cuenta=ajena&moneda=1&categoria=nada&dia=2020-02-30`,
      {
        waitUntil: "networkidle",
      },
    );
    check(
      "una dirección inválida abre igual, sin lo que no vale",
      await page.getByRole("region", { name: "Qué se muestra" }).isVisible(),
      true,
    );

    // ------------------------------------------------- views with a name
    await page.goto(`${WEB}/reportes?periodo=6-meses`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Vistas" }).click();
    const sheet = page.getByRole("dialog", { name: "Tus vistas" });
    check(
      "propone el nombre de lo que hay en pantalla",
      await sheet.getByLabel("Nombre", { exact: true }).inputValue(),
      "6 meses",
    );
    await sheet.getByLabel("Nombre", { exact: true }).fill("Medio año");
    await sheet.getByRole("button", { name: "Guardar vista" }).click();
    await sheet.getByRole("button", { name: "Cambiar el nombre de Medio año" }).click();
    await sheet.getByLabel("Nombre de la vista").fill("Mi semestre");
    await page.keyboard.press("Enter");
    await sheet.getByRole("button", { name: "Mi semestre", exact: true }).waitFor();
    await page.keyboard.press("Escape");

    await page.goto(`${WEB}/reportes?periodo=mes`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Vistas" }).click();
    await sheet.getByRole("button", { name: "Mi semestre", exact: true }).click();
    await page.waitForURL((url) => url.searchParams.get("periodo") === "6-meses");
    await settled();
    check(
      "una vista guardada se abre por su nombre",
      await period.innerText(),
      "6 meses",
    );

    await page.getByRole("button", { name: "Vistas" }).click();
    await sheet.getByRole("button", { name: "Borrar Mi semestre" }).click();
    await sheet.getByRole("button", { name: "Deshacer" }).click();
    check(
      "borrar se puede deshacer",
      await sheet.getByRole("button", { name: "Mi semestre", exact: true }).count(),
      1,
    );
    await sheet.getByRole("button", { name: "Borrar Mi semestre" }).click();
    check(
      "y borrada no queda en el dispositivo",
      await page.evaluate(() =>
        Object.keys(localStorage).some((key) =>
          key.startsWith("finflow.report-views."),
        ),
      ),
      false,
    );
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "detached" });
    await back.click();
    await page.waitForURL((url) => url.search === "");
    await settled();
    check(
      "«Volver a este mes» deja la vista inicial",
      await period.innerText(),
      "Este mes",
    );
    check(
      "y borra lo guardado",
      await page.evaluate(
        () =>
          Object.keys(localStorage).filter((key) => key.startsWith("finflow.reports."))
            .length,
      ),
      0,
    );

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
      ? "\ne2e reportes: todo bien. Cada cifra abre lo que la forma, y suma lo mismo."
      : `\ne2e reportes: ${failures} problema(s).`,
  );
  process.exitCode = failures === 0 ? 0 : 1;
}

await main();
