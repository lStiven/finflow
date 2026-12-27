/**
 * The alerts the app shows, turned into words, and which of them are new.
 *
 * The API hands over facts; the wording is decided here, in the same words
 * the Telegram message uses, so somebody who reads both reads one voice. The
 * counterparty is what the bank wrote — untrusted — and it only ever reaches
 * the screen as text, never as markup.
 *
 * Pure on purpose, like `@/lib/exporting`: loadable without a base URL, so it
 * is tested without the API client.
 */

import { pauseLines } from "@/alerts/modelPause";
import type { AlertsInboxEntry } from "@/api/queries";
import { formatMoney, percentChange } from "@/lib/money";
import { categoryLabel } from "@/merchants/categories";

/** How many new alerts become toasts at once; the rest are summed up. */
export const MAX_TOASTS = 3;

/** One budget line under a purchase; more than this is summed up. */
const MAX_BUDGET_LINES = 3;

const MAX_COUNTERPARTY = 64;

/** Charges named in one reminder; the rest are summed up. */
const MAX_REMINDER_CHARGES = 5;

/** An account's name, or the balance somebody typed: one short line. */
const MAX_ROUTE_END = 40;

/** How an end with no name reads — the table Telegram's message keeps. */
const INSTRUMENTS: Record<string, string> = {
  credit_card: "Tarjeta de crédito",
  debit_card: "Tarjeta débito",
  savings_account: "Cuenta de ahorros",
  checking_account: "Cuenta corriente",
  account: "Cuenta",
};

type RouteEnd = {
  name: string | null;
  instrument_kind: string | null;
  last_four: string | null;
};

/** The owner's name for one end, or else the instrument an alert named. */
export function routeEnd(end: RouteEnd): string {
  const name = oneLine(end.name ?? "", MAX_ROUTE_END);
  if (name) return name;

  const digits = (end.last_four ?? "").replace(/\D/g, "").slice(-4);
  if (!digits && end.instrument_kind === null) return "Otra cuenta";

  const kind = INSTRUMENTS[(end.instrument_kind ?? "").toLowerCase()] ?? "Cuenta";
  return digits ? `${kind} *${digits}` : kind;
}

const MONTHS = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];

export type Described = {
  title: string;
  lines: string[];
  tone: "outgoing" | "incoming" | "transfer" | "summary";
  /** The movement to open, when the alert is about one. */
  movementId: string | null;
  /** The alert is about declared bills: it opens Facturas. */
  opensBills?: boolean;
};

/** Collapses whitespace so bank text cannot forge a line, and trims it. */
export function oneLine(text: string, limit = MAX_COUNTERPARTY): string {
  const collapsed = text.split(/\s+/).filter(Boolean).join(" ");
  if (collapsed.length <= limit) return collapsed;
  return `${collapsed.slice(0, limit - 1).trimEnd()}…`;
}

function withoutSign(amount: string): string {
  return amount.trim().replace(/^[+-]/, "");
}

function budgetLine(budget: {
  name: string;
  currency: string;
  limit: string;
  remaining: string;
}): string {
  const name = oneLine(budget.name, 40) || "Presupuesto";
  const limit = formatMoney(budget.limit, budget.currency);
  const remaining = budget.remaining.trim();

  if (/^-/.test(remaining) && !/^-0*(\.0*)?$/.test(remaining)) {
    const over = formatMoney(withoutSign(remaining), budget.currency);
    return `${name}: vas ${over} por encima del tope de ${limit}`;
  }

  if (/^[+-]?0*(\.0*)?$/.test(remaining)) {
    return `${name}: llegaste al tope de ${limit}`;
  }

  return `${name}: te quedan ${formatMoney(remaining, budget.currency)} de ${limit}`;
}

function isoDay(value: string): { day: number; month: number } {
  const [, month, day] = value.split("-").map(Number);
  return { day: day ?? 0, month: month ?? 1 };
}

/** `21–27 sep`, or `28 sep – 4 oct` across a month. */
export function weekLabel(start: string, end: string): string {
  const from = isoDay(start);
  const to = isoDay(end);
  const monthOf = (month: number) => MONTHS[month - 1] ?? "";

  return from.month === to.month
    ? `${from.day}–${to.day} ${monthOf(to.month)}`
    : `${from.day} ${monthOf(from.month)} – ${to.day} ${monthOf(to.month)}`;
}

type Reminder = NonNullable<AlertsInboxEntry["reminder"]>;

/**
 * What is charged tomorrow. Without Telegram's total: the screen it opens
 * already adds the month up, and adding here would mean money as a float.
 */
function describeReminder(reminder: Reminder): Described {
  const { due_on: dueOn, charges } = reminder;
  const { day, month } = isoDay(dueOn);
  const lines = charges.slice(0, MAX_REMINDER_CHARGES).map((charge) => {
    const name = oneLine(charge.name, 40) || "Factura";
    const about = charge.approximate ? "unos " : "";
    return `${name}: ${about}${formatMoney(charge.amount, charge.currency)}`;
  });

  const extra = charges.length - MAX_REMINDER_CHARGES;
  if (extra > 0) lines.push(`y ${extra} ${extra === 1 ? "factura" : "facturas"} más`);

  return {
    // The date goes with the «mañana»: the bell keeps this for 30 days.
    title: `${charges.length === 1 ? "Se cobra" : "Se cobran"} mañana, ${day} ${MONTHS[month - 1] ?? ""}`,
    lines,
    tone: "summary",
    movementId: null,
    opensBills: true,
  };
}

export function describeEntry(entry: AlertsInboxEntry): Described {
  if (entry.kind === "movement" && entry.movement) {
    const movement = entry.movement;
    const outgoing = movement.direction === "outgoing";
    // On a transfer the counterparty is the other account, and «Gasto ·
    // Visa Platinum» about paying that card read as a charge on it: the two
    // ends say it instead.
    const lines = movement.route
      ? [
          `De: ${routeEnd(movement.route.source)}`,
          `A: ${routeEnd(movement.route.destination)}`,
        ]
      : [oneLine(movement.counterparty) || "Sin descripción"];

    // Not on a transfer: it would speak for one side only, and an end with
    // no account already reads as its instrument.
    if (movement.unassigned && !movement.transfer) lines.push("Sin cuenta asignada");

    for (const budget of movement.budgets.slice(0, MAX_BUDGET_LINES)) {
      lines.push(budgetLine(budget));
    }

    const extra = movement.budgets.length - MAX_BUDGET_LINES;
    if (extra > 0) {
      lines.push(`y ${extra} ${extra === 1 ? "presupuesto" : "presupuestos"} más`);
    }

    const amount = formatMoney(movement.amount, movement.currency);

    if (movement.transfer) {
      return {
        title: `Traslado entre cuentas ${amount}`,
        lines,
        tone: "transfer",
        movementId: movement.movement_id,
      };
    }

    return {
      title: `${outgoing ? "Gasto" : "Ingreso"} ${amount}`,
      lines,
      tone: outgoing ? "outgoing" : "incoming",
      movementId: movement.movement_id,
    };
  }

  if (entry.kind === "model_paused" && entry.pause) {
    return { ...pauseLines(entry.pause), tone: "summary", movementId: null };
  }

  if (entry.kind === "bill_reminder" && entry.reminder) {
    return describeReminder(entry.reminder);
  }

  const summary = entry.summary;
  if (!summary) {
    return { title: "Aviso", lines: [], tone: "summary", movementId: null };
  }

  const lines: string[] = [];
  const spent = formatMoney(summary.spent, summary.currency);

  if (summary.movements === 0) {
    lines.push("No registraste gastos esta semana.");
    if (summary.typical !== null) {
      lines.push(
        `Tu semana normal es de ${formatMoney(summary.typical, summary.currency)}.`,
      );
    }
  } else {
    lines.push(
      `Gastaste ${spent} en ${summary.movements} ${summary.movements === 1 ? "gasto" : "gastos"}.`,
    );

    if (summary.typical === null) {
      lines.push(
        "Es tu primera semana: desde la próxima te la comparo con las anteriores.",
      );
    } else {
      const typical = formatMoney(summary.typical, summary.currency);
      const change = percentChange(summary.typical, summary.spent);

      if (change === null) {
        lines.push("Las semanas anteriores no habías registrado gastos.");
      } else {
        const rounded = Math.round(change);
        lines.push(
          rounded === 0
            ? `Casi igual que tu semana normal (${typical}).`
            : `${Math.abs(rounded)} % ${rounded < 0 ? "menos" : "más"} que tu semana normal (${typical}).`,
        );
      }
    }
  }

  if (summary.rise) {
    const rise = summary.rise;
    const name = categoryLabel(rise.category, oneLine(rise.label, 40));
    lines.push(
      `Lo que más subió: ${name}, ${formatMoney(rise.spent, summary.currency)} (normalmente ${formatMoney(rise.typical, summary.currency)}).`,
    );
  }

  return {
    title: `Tu semana (${weekLabel(summary.week_start, summary.week_end)})`,
    lines,
    tone: "summary",
    movementId: null,
  };
}

/** How many entries the watcher asks for on each poll. */
export const INBOX_PAGE = 20;

/**
 * The entries that arrived since the last look, oldest first.
 *
 * `seen` null is the first look after the page opened: everything already
 * there is history, not news, and toasting a page of it on every reload is
 * how a notification becomes noise.
 *
 * `previous` is what the last look listed. When it was a full page, an entry
 * older than the oldest of it did not arrive — it came up from below because
 * something above it was dismissed or its movement erased — and toasting it
 * would announce a days-old purchase as new. A page that was not full showed
 * everything, so whatever is new in the next one is new.
 */
export function freshEntries(
  seen: ReadonlySet<string> | null,
  entries: readonly AlertsInboxEntry[],
  previous: readonly AlertsInboxEntry[] | null = null,
  page: number = INBOX_PAGE,
): AlertsInboxEntry[] {
  if (seen === null) return [];

  const floor =
    previous !== null && previous.length >= page
      ? Math.min(...previous.map((entry) => entry.created_at))
      : null;

  return entries
    .filter((entry) => !seen.has(entry.id))
    .filter((entry) => floor === null || entry.created_at >= floor)
    .reverse();
}

/** How many seen ids are remembered — more than the inbox ever lists. */
export const MAX_SEEN = 100;

/**
 * How many entries have not been seen in the open list.
 *
 * By id, never by time. A week's entry is stamped with a fixed instant so a
 * retried run lands on the same row — so one written late would be *older*
 * than a purchase already seen, and a rule of «newer than the last look»
 * would count it as seen without anybody having seen it.
 *
 * `seen` null is somebody who never opened the list: everything is unseen.
 */
export function unreadCount(
  entries: readonly AlertsInboxEntry[],
  seen: ReadonlySet<string> | null,
): number {
  if (seen === null) return entries.length;
  return entries.filter((entry) => !seen.has(entry.id)).length;
}

/** Where the ids already seen are kept, per user. */
export function seenKey(userId: string): string {
  return `finflow.alerts.seen.${userId}`;
}

export function readSeen(userId: string): Set<string> | null {
  try {
    const raw = window.localStorage.getItem(seenKey(userId));
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((id): id is string => typeof id === "string"))
      : null;
  } catch {
    // Private mode, blocked storage, garbage: everything reads as unseen,
    // which is the honest answer when nothing could be remembered.
    return null;
  }
}

/** Remembers these ids as seen, newest kept first, bounded. */
export function writeSeen(userId: string, ids: readonly string[]): void {
  try {
    const previous = readSeen(userId) ?? new Set<string>();
    const merged = [...new Set([...ids, ...previous])].slice(0, MAX_SEEN);
    window.localStorage.setItem(seenKey(userId), JSON.stringify(merged));
  } catch {
    // Nothing to do: the badge just comes back next time.
  }
}
