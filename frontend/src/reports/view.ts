/**
 * What Reportes is showing, as its address says it — and how it is remembered.
 *
 * The address holds the whole choice: period, account, currency and what is
 * hidden from the chart. That is what makes «Atrás» undo the last change, a
 * link open the same thing somewhere else, and a reload change nothing.
 *
 * Every value is untrusted. Somebody edits it, an old link carries a period
 * that no longer exists, an account was closed: whatever is not valid is left
 * out and the rest still opens.
 */

import type { Currency } from "@/api/queries";
import {
  currentMonthKey,
  dayStringOf,
  fromLocalInput,
  monthKeyOf,
  monthRange,
} from "@/lib/dates";
import {
  PRESETS,
  type PresetId,
  type Range,
  reportingNow,
  resolveRange,
  sameDaysBefore,
} from "@/lib/periods";
import type { View } from "@/reports/shape";

export type ReportSearch = {
  periodo?: PresetId;
  /** Only with `periodo: "custom"`, as `YYYY-MM-DD`, both included. */
  from?: string;
  to?: string;
  cuenta?: string;
  moneda?: string;
  /** Against the average of three months; absent, against the month before. */
  comparar?: "promedio";
  /** How «En qué se fue» is grouped; absent, by category. */
  por?: Grouping;
  /** What the whole screen is filtered by. */
  categoria?: string;
  /** A merchant's id. */
  comercio?: string;
  /** One day inside the period, `YYYY-MM-DD`. */
  dia?: string;
  /** Series switched off in the chart, `ingresos,mercado`. */
  ocultas?: string;
};

/** The two that are not the default one. */
export type Grouping = "comercio" | "dia";

const DEFAULT_PERIOD: PresetId = "mes";
/** Past this, custom dates read better month by month than day by day. */
const LONGEST_RUN_DAYS = 45;

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** A calendar day that exists: the 31st of February is not one. */
export function dayOrNothing(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const at = fromLocalInput(`${value}T00:00`);
  return at !== null && dayStringOf(at) === value ? value : undefined;
}

function hiddenOrNothing(value: unknown): string | undefined {
  const keys = hiddenKeys(text(value));
  return keys.length > 0 ? keys.join(",") : undefined;
}

export function hiddenKeys(value: string | undefined): string[] {
  if (!value) return [];
  return [...new Set(value.split(",").filter((key) => /^[\w:.-]{1,80}$/.test(key)))];
}

/** Only the entries that hold something, so an address never says `?cuenta=`. */
function compact<T extends object>(search: T): T {
  return Object.fromEntries(
    Object.entries(search).filter(([, value]) => value !== undefined),
  ) as T;
}

/** The address, or anything else that claims to be a view, read as one. */
export function parseSearch(raw: Record<string, unknown>): ReportSearch {
  const periodo = PRESETS.find((entry) => entry.id === raw.periodo)?.id;
  const from = dayOrNothing(raw.from);
  const to = dayOrNothing(raw.to);
  // A custom period is its two dates. Without both, in order, there is none.
  const dated = periodo === "custom" && from && to && from <= to;

  return compact({
    periodo: periodo === "custom" && !dated ? undefined : periodo,
    from: dated ? from : undefined,
    to: dated ? to : undefined,
    cuenta: text(raw.cuenta),
    moneda:
      typeof raw.moneda === "string" && /^[A-Z]{3}$/.test(raw.moneda)
        ? raw.moneda
        : undefined,
    comparar: raw.comparar === "promedio" ? "promedio" : undefined,
    por: raw.por === "comercio" || raw.por === "dia" ? raw.por : undefined,
    categoria: text(raw.categoria),
    comercio:
      typeof raw.comercio === "string" && /^[\w-]{1,64}$/.test(raw.comercio)
        ? raw.comercio
        : undefined,
    dia: dayOrNothing(raw.dia),
    ocultas: hiddenOrNothing(raw.ocultas),
  });
}

/**
 * One change on top of what was chosen.
 *
 * Another period has other days and draws other series, so a day picked in the
 * old one and what was hidden from its chart do not travel to it.
 */
export function withChange(
  search: ReportSearch,
  change: Partial<ReportSearch>,
): ReportSearch {
  const moved = "periodo" in change ? { dia: undefined, ocultas: undefined } : {};
  return parseSearch({ ...search, ...moved, ...change });
}

/**
 * Tapping a row filters the screen by it, and opens the next question: a
 * category is made of merchants, and a merchant of days. Left on the same
 * grouping, the list would be the one row that was just tapped.
 */
export function pickOf(
  filter: "categoria" | "comercio",
  value: string,
): Partial<ReportSearch> {
  return { [filter]: value, por: filter === "categoria" ? "comercio" : "dia" };
}

/** Taking a filter away goes back to the grouping it was chosen from. */
export function dropOf(
  filter: "categoria" | "comercio" | "dia",
): Partial<ReportSearch> {
  if (filter === "dia") return { dia: undefined };
  return {
    [filter]: undefined,
    por: filter === "categoria" ? undefined : "comercio",
  };
}

/** Whether two say the same, in whatever order an address wrote it. */
export function sameView(left: ReportSearch, right: ReportSearch): boolean {
  const written = (search: ReportSearch) => JSON.stringify(parseSearch({ ...search }));
  return written(left) === written(right);
}

/** This month, every account, nothing hidden: what somebody sees the first time. */
export function isInitialView(search: ReportSearch): boolean {
  const { periodo = DEFAULT_PERIOD, ...rest } = compact(search);
  return periodo === DEFAULT_PERIOD && Object.keys(rest).length === 0;
}

type Holdings = {
  net_worth: { currency: string }[];
  accounts: { id: string }[];
  /** The categories that exist, with the ones this person wrote. */
  categories?: readonly string[];
};

/** The choice turned into the window, currency and account every read shares. */
export function resolveView(search: ReportSearch, holdings: Holdings): View {
  const preset = search.periodo ?? DEFAULT_PERIOD;
  const range = resolveRange(preset, { from: search.from, to: search.to }) ??
    resolveRange(DEFAULT_PERIOD) ?? { from: 0, to: 86_400 };
  const held = holdings.net_worth.map((entry) => entry.currency);

  const month =
    preset === "mes" || preset === "mes-pasado" ? monthKeyOf(range.from) : null;
  const previous = sameDaysBefore(range, { yearly: preset === "ano" });
  const averaged = month !== null && search.comparar === "promedio";

  return {
    range,
    running: range.to >= reportingNow(),
    mode:
      month !== null ||
      (preset === "custom" && range.to - range.from <= LONGEST_RUN_DAYS * 86_400)
        ? "run"
        : "months",
    month,
    previous,
    windows: averaged
      ? [1, 2, 3].map((times) => sameDaysBefore(range, { times }))
      : [previous],
    currency: (search.moneda && held.includes(search.moneda)
      ? search.moneda
      : (held[0] ?? "COP")) as Currency,
    accountId: holdings.accounts.some((account) => account.id === search.cuenta)
      ? search.cuenta
      : undefined,
    category:
      search.categoria && holdings.categories?.includes(search.categoria)
        ? search.categoria
        : undefined,
    merchantId: search.comercio,
    day:
      search.dia &&
      search.dia >= dayStringOf(range.from) &&
      search.dia <= dayStringOf(Math.min(range.to, reportingNow()) - 1)
        ? search.dia
        : undefined,
  };
}

/* ------------------------------------------------------------ one category */

export type CategorySearch = Pick<
  ReportSearch,
  "periodo" | "from" | "to" | "cuenta" | "moneda"
> & {
  c?: string;
  /** One month by its name, `2026-10`. It wins over `periodo`. */
  mes?: string;
};

export function parseCategorySearch(raw: Record<string, unknown>): CategorySearch {
  const { periodo, from, to, cuenta, moneda } = parseSearch(raw);
  const mes =
    typeof raw.mes === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw.mes)
      ? raw.mes
      : undefined;

  return compact({ c: text(raw.c), mes, periodo, from, to, cuenta, moneda });
}

/**
 * The same period, account and currency, in one category's report.
 *
 * Last month travels by its name rather than as «mes pasado», because from
 * there the arrows step month by month and need one to step from.
 */
export function categorySearch(
  search: ReportSearch,
  category?: string,
  thisMonth: string = currentMonthKey(),
): CategorySearch {
  const { periodo, from, to, cuenta, moneda } = search;
  const range = periodo === "mes-pasado" ? resolveRange("mes-pasado") : null;
  const single = periodo === undefined || periodo === "mes" || range !== null;
  const mes = range ? dayStringOf(range.from).slice(0, 7) : undefined;

  return compact({
    c: category,
    mes: mes === thisMonth ? undefined : mes,
    periodo: single ? undefined : periodo,
    from,
    to,
    cuenta,
    moneda,
  });
}

export type CategoryPeriod = {
  range: Range;
  /** The month it is, when it is one: what the arrows step from. */
  month: string | null;
};

/** The window one category's report covers. */
export function categoryPeriod(search: CategorySearch): CategoryPeriod {
  const thisMonth = currentMonthKey();
  const running = {
    range: resolveRange("mes") ?? { from: 0, to: 86_400 },
    month: thisMonth,
  };
  const named =
    search.mes ??
    (search.periodo === "mes-pasado"
      ? dayStringOf(resolveRange("mes-pasado")?.from ?? 0).slice(0, 7)
      : undefined);

  if (named !== undefined) {
    const range = named < thisMonth ? monthRange(named) : null;
    return range ? { range, month: named } : running;
  }
  if (search.periodo === undefined || search.periodo === "mes") return running;

  const range = resolveRange(search.periodo, { from: search.from, to: search.to });
  return range ? { range, month: null } : running;
}

/* ------------------------------------------------------------- remembered */

/**
 * The last view, in this browser and per account, like `lib/help`: two people
 * on one laptop must not open each other's.
 *
 * What is kept is the choice and never what it showed: no amount is ever
 * written here. A period is kept by its name, so «este mes» saved in December
 * opens January in January.
 */
function keyFor(userId: string): string {
  return `finflow.reports.${userId}`;
}

/** Read as defensively as an address: storage is somebody else's text too. */
export function parseStoredView(raw: string | null): ReportSearch | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    const view = parseSearch(parsed as Record<string, unknown>);
    return isInitialView(view) ? null : view;
  } catch {
    return null;
  }
}

export function lastView(userId: string): ReportSearch | null {
  try {
    return parseStoredView(window.localStorage.getItem(keyFor(userId)));
  } catch {
    return null;
  }
}

/**
 * Keeps this view, or forgets the one there was when this is the initial one.
 *
 * A day is not kept: «este mes» means another month in January, and the 18th
 * of December would come back as a filter on nothing.
 */
export function rememberView(userId: string, shown: ReportSearch): void {
  const search = compact({ ...shown, dia: undefined });
  try {
    if (isInitialView(search)) window.localStorage.removeItem(keyFor(userId));
    else window.localStorage.setItem(keyFor(userId), JSON.stringify(search));
  } catch {
    // Not remembered: the next visit opens on this month, which is no worse.
  }
}

/**
 * The view to open instead of the one asked for, or null to open that one.
 *
 * A link that says anything wins; then the last view; then the initial one.
 * Only on arrival: once here, an address with nothing in it is «Volver a este
 * mes» or «Atrás», and putting the old view back would undo what was just
 * done.
 */
export function viewToRestore({
  search,
  saved,
  arriving,
}: {
  search: ReportSearch;
  saved: ReportSearch | null;
  arriving: boolean;
}): ReportSearch | null {
  return arriving && Object.keys(compact(search)).length === 0 ? saved : null;
}
