/**
 * The rules the bills screen cannot be trusted to get right inline.
 *
 * Same split as `alerts/channels.ts`: what the screen *looks* like is checked
 * by looking at it, and what has an answer worth pinning lives here. That is
 * mostly the two totals — which are two and not one on purpose, and which a
 * screen showing the wrong one would turn into a number nobody can trust.
 *
 * Nothing here computes a date. The calendar is the server's, and a second
 * implementation in the browser would be a second answer to "when is the
 * next charge", drifting from the first the moment one of them was fixed.
 */

import type { Bill, BillCadence, BillOccurrence, BillTotal } from "@/api/queries";

/** What each cadence is called where somebody reads it. */
const CADENCE_LABEL: Record<BillCadence, string> = {
  weekly: "Cada semana",
  biweekly: "Cada dos semanas",
  monthly: "Cada mes",
  bimonthly: "Cada dos meses",
  quarterly: "Cada tres meses",
  annual: "Cada año",
};

export function cadenceLabel(cadence: BillCadence): string {
  return CADENCE_LABEL[cadence];
}

/** Every cadence, in the order a picker should offer them. */
export const CADENCES: readonly BillCadence[] = [
  "monthly",
  "biweekly",
  "weekly",
  "bimonthly",
  "quarterly",
  "annual",
];

export type BillState = "paused" | "frozen" | "overdue" | "active";

/**
 * What the card should be saying about this bill, in one word.
 *
 * The order is the whole rule and it is not alphabetical. A paused bill
 * outranks everything: it is predicting nothing, so "overdue" about it would
 * be a charge nobody is expecting. Frozen outranks overdue for the same
 * reason — a bill whose account is closed is not late, it is stopped.
 */
export function billState(bill: Bill): BillState {
  if (bill.status === "paused") return "paused";
  if (bill.frozen) return "frozen";
  if (bill.next_occurrence?.state === "overdue") return "overdue";
  return "active";
}

/**
 * Whether this bill takes part in the totals on screen.
 *
 * Income is declared — a salary is a real recurring series and the next
 * deliverable wants it — but it is never netted off what the month costs. A
 * total that subtracted it would report a month costing less than it costs.
 */
export function countsTowardsSpending(bill: Bill): boolean {
  return bill.direction === "outgoing" && bill.status !== "paused";
}

/**
 * The one currency a header can show, when there is exactly one.
 *
 * With two or more the header has to show them apart, because adding pesos
 * to dollars needs a rate this app does not have. Returning null is how the
 * screen finds out it has to list rather than headline.
 */
export function singleTotal(totals: readonly BillTotal[]): BillTotal | null {
  return totals.length === 1 ? (totals[0] ?? null) : null;
}

/** The charges of one day, for a list that groups by date. */
export type DayGroup = {
  day: string;
  occurrences: BillOccurrence[];
};

/**
 * Occurrences grouped by the day they fall on, keeping the server's order.
 *
 * The server already sorts by date across every bill, so this only has to
 * preserve that — sorting again here would be a second opinion about order,
 * and the two would disagree the day one of them learned about ties.
 */
export function groupByDay(occurrences: readonly BillOccurrence[]): DayGroup[] {
  const groups: DayGroup[] = [];

  for (const occurrence of occurrences) {
    const last = groups.at(-1);

    if (last && last.day === occurrence.due_on) {
      last.occurrences.push(occurrence);
    } else {
      groups.push({ day: occurrence.due_on, occurrences: [occurrence] });
    }
  }

  return groups;
}

/**
 * An amount as somebody typed it, turned into what the API takes.
 *
 * Lifted from the alerts card rather than shared with it: that one parses a
 * floor, which may legitimately be empty, and this one parses a price, which
 * may not. Folding them together would mean one of the two callers reading
 * "" as a real answer.
 */
export function parseAmount(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === "" || !/^[\d.,\s]*$/.test(trimmed)) return null;

  const decimal = trimmed.match(/,(\d{1,2})$/);
  const whole = (decimal ? trimmed.slice(0, -decimal[0].length) : trimmed).replace(
    /[.,\s]/g,
    "",
  );

  if (whole === "") return null;

  const amount = decimal ? `${whole}.${decimal[1]}` : whole;
  if (!/^\d+(\.\d+)?$/.test(amount)) return null;

  // A bill for nothing is refused by the server too; refusing it here is what
  // keeps the form from asking twice.
  return Number(amount) > 0 ? amount : null;
}

/**
 * What an amount field shows while somebody is still typing in it.
 *
 * Reads the same way `parseAmount` does, so what is on screen is always what
 * would be sent: a comma with up to two digits after it is the decimal one, and
 * anything longer was grouping. Letters are dropped rather than refused.
 */
export function typeAmount(raw: string): string {
  const typed = raw.replace(/[^\d.,]/g, "");
  const decimal = typed.match(/,(\d{0,2})$/);
  const whole = (decimal ? typed.slice(0, -decimal[0].length) : typed)
    .replace(/[.,]/g, "")
    .replace(/^0+(?=\d)/, "");
  if (whole === "") return "";

  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

  return decimal ? `${grouped},${decimal[1]}` : grouped;
}

export type AmountEdit = {
  value: string;
  /** Digits and commas to the right of the caret: dots come and go around it. */
  behind: number;
  /** What the field said before a third decimal turned it into thousands. */
  undo: { from: string; to: string } | null;
};

const counted = (text: string) => (text.match(/[\d,]/g) ?? []).length;

/**
 * One keystroke on an amount: what the field says next, and where the caret is.
 *
 * Two of them cannot be read from the text alone. Deleting a dot deletes
 * nothing, since it would come straight back, so the digit beside it goes. And
 * «12,505» reads as twelve thousand, so taking that last 5 back has to return
 * to «12,50» and not to «1.250», a hundred times what somebody meant.
 */
export function editAmount({
  before,
  raw,
  caret,
  forward = false,
  undo = null,
}: {
  before: string;
  raw: string;
  caret: number;
  /** Deleted with Supr: the digit after the caret, not the one before it. */
  forward?: boolean;
  undo?: AmountEdit["undo"];
}): AmountEdit {
  const left = raw.slice(0, caret);
  const right = raw.slice(caret);

  if (undo && before === undo.to && raw === undo.to.slice(0, -1)) {
    return { value: undo.from, behind: 0, undo: null };
  }

  if (before === `${left}.${right}`) {
    const kept = forward ? left + right.slice(1) : left.slice(0, -1) + right;

    return {
      value: typeAmount(kept),
      behind: counted(forward ? right.slice(1) : right),
      undo: null,
    };
  }

  const value = typeAmount(raw);
  const third = /,\d{2}$/.test(before) && raw.slice(0, -1) === before;

  return {
    value,
    behind: counted(right),
    undo: third && !value.includes(",") ? { from: before, to: value } : null,
  };
}

/** The stored amount, back in the shape a field shows. */
export function formatAmountInput(amount: string): string {
  const dot = amount.indexOf(".");
  const whole = dot === -1 ? amount : amount.slice(0, dot);
  const cents = dot === -1 ? "" : amount.slice(dot + 1);
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

  return cents !== "" && Number(cents) > 0 ? `${grouped},${cents}` : grouped;
}

/**
 * How far away a charge is, in words somebody reads without doing arithmetic.
 *
 * "El 4 de octubre" is a date; "en 3 días" is an answer. The card shows both
 * because they do different work: the first is what you check against your
 * bank, the second is what tells you whether to care today.
 *
 * Both dates are plain `YYYY-MM-DD` — calendar days, never instants. Building
 * a `Date` from one and reading it back in another zone is how a charge due on
 * the 1st starts showing up on the 31st.
 */
export function daysUntil(due: string, today: string): number {
  return Math.round(
    (Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
  );
}

export function whenLabel(due: string, today: string): string {
  const days = daysUntil(due, today);

  if (days === 0) return "hoy";
  if (days === 1) return "mañana";
  if (days === -1) return "ayer";
  if (days > 1) return `en ${days} días`;

  return `hace ${Math.abs(days)} días`;
}

/**
 * How much of the month is already answered for, from 0 to 1.
 *
 * What the bar under the total draws, and it now means something it could not
 * mean before: the filled part is money that has actually left, not merely
 * days that have gone past. A month nearly over with nothing confirmed reads
 * empty, which is the honest picture and the one worth acting on.
 *
 * Returns 0 rather than dividing by zero when nothing is expected: a month
 * with no bills has no proportion to show, and an empty bar says so.
 */
export function settledShare(expected: string, outstanding: string): number {
  const total = Number(expected);
  if (!Number.isFinite(total) || total <= 0) return 0;

  const left = Number(outstanding);
  const share = (total - (Number.isFinite(left) ? left : 0)) / total;

  return Math.min(1, Math.max(0, share));
}

/** Whether anybody has answered for this charge, either way. */
export function isSettled(occurrence: BillOccurrence): boolean {
  return occurrence.state === "paid" || occurrence.state === "skipped";
}

/**
 * What a charge's state is called where somebody reads it.
 *
 * Null for the ordinary case. A charge nobody has answered for and whose day
 * has not come needs no word beside it — labelling every row "pendiente" is
 * how the two that do need a word stop being visible.
 *
 * **Income is not paid, it arrives.** A declared salary is a charge like any
 * other here and goes through the same buttons, but "sin pagar" beside the
 * money somebody is waiting *for* reads as a debt they owe. The verb follows
 * the direction, which is the one thing about a bill that decides it.
 */
export function chargeLabel(occurrence: BillOccurrence): string | null {
  const incoming = occurrence.direction === "incoming";

  if (occurrence.state === "paid") return incoming ? "Recibido" : "Pagado";
  if (occurrence.state === "skipped") return "Este mes no";
  if (occurrence.state === "overdue") return incoming ? "Sin llegar" : "Sin pagar";

  return null;
}

/**
 * Whether the charge was answered by a movement that was already there.
 *
 * The difference decides what the undo does, which is why it is a question
 * worth asking before drawing a button: taking back a confirmation erases a
 * movement this app wrote, and taking back a link erases nothing at all.
 */
export function isMatched(occurrence: BillOccurrence): boolean {
  return occurrence.settled_by === "matched";
}

/** The three words the buttons on a charge use, in its own direction. */
export type ChargeVerbs = {
  /** Confirm it happened. */
  settle: string;
  /** Take that confirmation back. */
  undo: string;
  /** What the amount field on the confirmation is asking for. */
  amount: string;
};

export function chargeVerbs(occurrence: BillOccurrence): ChargeVerbs {
  if (isMatched(occurrence)) {
    // «Deshacer el pago» would be a lie here: nothing is erased, and the
    // movement stays exactly where the bank put it. What goes away is this
    // app's claim about which charge it paid.
    return occurrence.direction === "incoming"
      ? { settle: "Ya llegó", undo: "No era este movimiento", amount: "Llegó" }
      : { settle: "Ya lo pagué", undo: "No era este movimiento", amount: "Salió" };
  }

  // «Ya lo pagué», not «Pagar»: nothing here pays anything. It writes down
  // money that already left, and the old verb read as an order to send it.
  return occurrence.direction === "incoming"
    ? { settle: "Ya llegó", undo: "Desmarcar", amount: "Llegó" }
    : { settle: "Ya lo pagué", undo: "Desmarcar", amount: "Salió" };
}

/**
 * How a bill's charge gets answered, which is what its pending row tells.
 *
 * * `automatic` — it charges itself: armed, and armed by this charge's day.
 * * `bank` — the bank reports it: some charge of it was already paid by a
 *   movement the bank sent, or it names whom it is paid to (that merchant's
 *   payments arrive as alerts). Marking it by hand first counts it twice.
 * * `manual` — nothing will answer it but its owner.
 */
export type PaymentMode = "automatic" | "bank" | "manual";

export function paymentMode(bill: Bill, dueOn: string): PaymentMode {
  if (bill.autopay && (bill.autopay_from === null || bill.autopay_from <= dueOn)) {
    return "automatic";
  }

  if (bill.reported_by_bank || bill.merchant_id !== null) return "bank";

  return "manual";
}

/** The days an automatic charge waits for the bank, as the server does. */
export const MATCH_WINDOW_DAYS = 5;

/** `YYYY-MM-DD` plus some days, as a calendar day and never an instant. */
export function addDays(day: string, days: number): string {
  const moved = new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000);

  return moved.toISOString().slice(0, 10);
}

/**
 * When a pending charge falls, in words that say whether to care today.
 *
 * Past its day it says so, and past its grace — the server's `overdue` — it
 * says it is late. Income arrives rather than falls due.
 */
export function dueLabel(occurrence: BillOccurrence, today: string): string {
  const days = daysUntil(occurrence.due_on, today);
  const incoming = occurrence.direction === "incoming";

  if (days < 0) {
    const ago = Math.abs(days) === 1 ? "1 día" : `${Math.abs(days)} días`;

    if (incoming) return `debía llegar hace ${ago}`;

    return occurrence.state === "overdue" ? `atrasado ${ago}` : `venció hace ${ago}`;
  }

  const verb = incoming ? "llega" : "vence";

  if (days === 0) return `${verb} hoy`;
  if (days === 1) return `${verb} mañana`;

  return `${verb} en ${days} días`;
}

/** What will happen to a pending charge, said beside it. */
export function pendingHint(
  mode: PaymentMode,
  occurrence: BillOccurrence,
  formatDay: (day: string) => string,
): string {
  const incoming = occurrence.direction === "incoming";

  if (mode === "automatic") {
    return `Si para el ${formatDay(addDays(occurrence.due_on, MATCH_WINDOW_DAYS))} no llega nada del banco, Finflow lo anota solo.`;
  }

  if (mode === "bank") {
    return incoming
      ? "Se marca solo cuando el banco avise que llegó."
      : "Se marca solo cuando llegue el correo del banco.";
  }

  return incoming
    ? "Tu banco no lo avisa: márcalo cuando llegue."
    : "Tu banco no lo avisa: márcalo cuando lo pagues.";
}

/** How a charge that is done got done, in a few words beside it. */
export function doneHow(occurrence: BillOccurrence, bill: Bill | undefined): string {
  if (occurrence.state === "skipped") return "este mes no";
  if (isMatched(occurrence)) return "llegó del banco";

  return bill?.autopay ? "lo anotó Finflow" : "lo marcaste tú";
}

/**
 * The month's charges split by what is left to do: pending first, by day,
 * then what is done. Arranged by state rather than by date, because the
 * question somebody opens this with is «what do I still owe?».
 */
export function splitMonth(occurrences: readonly BillOccurrence[]): {
  pending: BillOccurrence[];
  done: BillOccurrence[];
} {
  const byDay = [...occurrences].sort((a, b) => a.due_on.localeCompare(b.due_on));

  return {
    pending: byDay.filter((occurrence) => !isSettled(occurrence)),
    done: byDay.filter((occurrence) => isSettled(occurrence)),
  };
}

/**
 * What the charge actually cost, which is not always what the bill projected.
 *
 * The gym raised its price and the owner confirmed the real figure. Reading
 * the projection back at them once the money has moved would mean the screen
 * and their account disagree.
 */
export function chargedAmount(occurrence: BillOccurrence): string {
  return occurrence.settled_amount ?? occurrence.amount;
}

/** The letter a bill is recognised by when there is no icon for it. */
export function initialOf(name: string): string {
  return [...name.trim()][0]?.toUpperCase() ?? "·";
}

/** How a bill stands this month, in the order the screen sorts its cards. */
export type MonthStatus =
  | "late"
  | "pending"
  | "done"
  | "skipped"
  | "none"
  | "paused"
  | "frozen";

export type MonthReading = { status: MonthStatus; label: string };

/** Lower first: what still needs somebody goes to the top of the grid. */
export const MONTH_ORDER: Record<MonthStatus, number> = {
  late: 0,
  pending: 1,
  done: 2,
  skipped: 3,
  none: 4,
  frozen: 5,
  paused: 6,
};

/**
 * What a bill's card says about this month, in one or two words.
 *
 * The card used to describe the bill — its amount, its cadence, its next date
 * — and nothing about whether this month's charge was answered, which left the
 * owner matching tiles against the list below to find out. This is that
 * answer, read from the month's own charges, so the tile and the list can
 * never disagree.
 *
 * Paused and frozen outrank everything, as in `billState`: a bill that is
 * predicting nothing has no month to report on.
 */
export function monthReading(
  bill: Bill,
  occurrences: readonly BillOccurrence[],
): MonthReading {
  const incoming = bill.direction === "incoming";

  if (bill.status === "paused") return { status: "paused", label: "En pausa" };
  if (bill.frozen) return { status: "frozen", label: "Cuenta cerrada" };

  const mine = occurrences.filter((each) => each.bill_id === bill.id);
  if (mine.length === 0) return { status: "none", label: "Sin cobro este mes" };

  if (mine.some((each) => each.state === "overdue")) {
    return { status: "late", label: incoming ? "Sin llegar" : "Atrasada" };
  }

  const settled = mine.filter(isSettled);
  if (settled.length === mine.length) {
    return settled.every((each) => each.state === "skipped")
      ? { status: "skipped", label: "Este mes no" }
      : { status: "done", label: incoming ? "Recibida" : "Pagada" };
  }

  if (settled.length > 0) {
    return {
      status: "pending",
      label: `${settled.length} de ${mine.length} ${incoming ? "recibidas" : "pagadas"}`,
    };
  }

  return { status: "pending", label: incoming ? "Por llegar" : "Por pagar" };
}
