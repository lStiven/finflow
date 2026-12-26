/**
 * What the month screen decides before it draws anything.
 *
 * One rule runs through all of it: **a charge is in exactly one place**. What
 * needs an answer is in the tray, what is on its way is in the month's line,
 * and what is answered is folded above it. The old screen listed the same
 * charge up to three times, and nobody could tell which one to press.
 *
 * As in `schedule.ts`, nothing here computes when a charge falls: the dates
 * are the server's and this only sorts them into groups.
 */

import type {
  AutomaticSettlement,
  Bill,
  BillOccurrence,
  BillsSettlement,
  BillsView,
  ChargeCandidate,
} from "@/api/queries";
import { chargedAmount, isSettled, paymentMode, splitMonth } from "@/bills/schedule";
import { monthLabel } from "@/budgets/progress";
import { sumOf } from "@/lib/money";

/** One charge's identity on screen: the bill and the day, never the bill alone. */
export function chargeKey(billId: string, dueOn: string): string {
  return `${billId}:${dueOn}`;
}

export function keyOf(occurrence: BillOccurrence): string {
  return chargeKey(occurrence.bill_id, occurrence.due_on);
}

/** Something only its owner can answer. */
export type AttentionItem =
  /** Past its day and its grace, with whatever movements could be it. */
  | {
      kind: "overdue";
      key: string;
      bill: Bill | undefined;
      occurrence: BillOccurrence;
      candidates: readonly ChargeCandidate[];
    }
  /** The bill's account is closed, so nothing about it can be confirmed. */
  | {
      kind: "frozen";
      key: string;
      bill: Bill;
      occurrences: readonly BillOccurrence[];
    }
  /** Movements that could be this charge, on one that is not late. */
  | {
      kind: "match";
      key: string;
      name: string;
      occurrence: BillOccurrence;
      candidates: readonly ChargeCandidate[];
      /** Of another month: the view on screen will never say it was answered. */
      stray?: boolean;
    }
  /** Answered on its own as the screen opened, and nobody has seen it yet. */
  | { kind: "settled"; key: string; settled: AutomaticSettlement };

/** The order they are asked in: what is late before what only wants a nod. */
const ORDER: Record<AttentionItem["kind"], number> = {
  overdue: 0,
  frozen: 1,
  match: 2,
  settled: 3,
};

export type Month = {
  attention: AttentionItem[];
  /** Nobody has answered for it, and nobody has to yet. */
  upcoming: BillOccurrence[];
  done: BillOccurrence[];
};

/**
 * The month, each charge in its one place.
 *
 * `answered` is what this visit already replied to without the server having
 * anything to store: «está bien», «ninguno de estos». `strays` lets in what the
 * sweep found outside the month on screen — last month's charge, settled today
 * — and only the current month asks for them.
 */
export function readMonth({
  view,
  settlement,
  answered,
  strays,
}: {
  view: BillsView;
  settlement: BillsSettlement | undefined;
  answered: ReadonlySet<string>;
  strays: boolean;
}): Month {
  const bills = new Map(view.bills.map((bill) => [bill.id, bill]));
  const inView = new Map(view.occurrences.map((each) => [keyOf(each), each]));
  const attention: AttentionItem[] = [];
  const taken = new Set<string>();
  // The sweep is read once a visit. A charge of these days that is missing from
  // the view left it since, with its bill, and there is nothing to ask about.
  const isStray = ({ due_on: due }: BillOccurrence) =>
    strays && (due < view.since || due > view.until);

  const proposals = new Map(
    (settlement?.proposals ?? [])
      .map((each) => [chargeKey(each.bill_id, each.occurrence.due_on), each] as const)
      .filter(([key]) => !answered.has(key)),
  );

  const { pending, done } = splitMonth(view.occurrences);
  const frozen = new Map<string, BillOccurrence[]>();

  for (const occurrence of pending) {
    const key = keyOf(occurrence);
    const bill = bills.get(occurrence.bill_id);

    // Frozen outranks overdue, as in `billState`: a bill whose account is
    // closed is not late, it is stopped, and the server refuses both answers.
    if (bill?.frozen) {
      const held = frozen.get(bill.id);
      if (held) held.push(occurrence);
      else frozen.set(bill.id, [occurrence]);
      taken.add(key);
      continue;
    }

    const proposal = proposals.get(key);

    if (occurrence.state === "overdue") {
      attention.push({
        kind: "overdue",
        key,
        bill,
        occurrence,
        candidates: proposal?.candidates ?? [],
      });
      taken.add(key);
    } else if (proposal) {
      attention.push({
        kind: "match",
        key,
        name: proposal.bill_name,
        occurrence,
        candidates: proposal.candidates,
      });
      taken.add(key);
    }
  }

  for (const [billId, occurrences] of frozen) {
    const bill = bills.get(billId);
    if (bill) {
      attention.push({
        kind: "frozen",
        key: `frozen:${billId}`,
        bill,
        occurrences,
      });
    }
  }

  for (const [key, proposal] of proposals) {
    const bill = bills.get(proposal.bill_id);
    if (!isStray(proposal.occurrence) || !bill) continue;
    // The server refuses to link either of these.
    if (bill.frozen || bill.status === "paused") continue;
    attention.push({
      kind: "match",
      key,
      name: proposal.bill_name,
      occurrence: proposal.occurrence,
      candidates: proposal.candidates,
      stray: true,
    });
  }

  for (const settled of settlement?.settled ?? []) {
    const key = keyOf(settled.occurrence);
    if (answered.has(key) || !bills.has(settled.occurrence.bill_id)) continue;
    const now = inView.get(key);
    // Taken back since, or not refreshed yet: it is no longer news either way.
    if (now ? now.state !== "paid" : !isStray(settled.occurrence)) continue;
    attention.push({ kind: "settled", key, settled });
    taken.add(key);
  }

  return {
    attention: attention.sort((a, b) => ORDER[a.kind] - ORDER[b.kind]),
    upcoming: pending.filter((each) => !taken.has(keyOf(each))),
    done: done.filter((each) => !taken.has(keyOf(each))),
  };
}

export type DoneTally = {
  paid: number;
  received: number;
  skipped: number;
  /** What left, per currency, exactly. Income is never netted off it. */
  spent: { currency: string; amount: string }[];
};

/**
 * What the folded group says about itself. Paid and skipped are counted apart:
 * the old «9 pagados» included two that nobody had paid.
 */
export function tallyDone(done: readonly BillOccurrence[]): DoneTally {
  const paid = done.filter((each) => each.state === "paid");
  const outgoing = paid.filter((each) => each.direction === "outgoing");
  const currencies = [...new Set(outgoing.map((each) => each.currency))];

  return {
    paid: outgoing.length,
    received: paid.length - outgoing.length,
    skipped: done.length - paid.length,
    spent: currencies.flatMap((currency) => {
      const amount = sumOf(
        outgoing.filter((each) => each.currency === currency).map(chargedAmount),
      );

      return amount === null ? [] : [{ currency, amount }];
    }),
  };
}

/** «3 pagados, $ 396.000 · 1 este mes no». */
export function doneLabel(
  tally: DoneTally,
  format: (amount: string, currency: string) => string,
): string {
  const parts: string[] = [];

  if (tally.paid > 0) {
    const spent = tally.spent.map((each) => format(each.amount, each.currency));
    parts.push(
      [`${tally.paid} ${tally.paid === 1 ? "pagado" : "pagados"}`, ...spent].join(", "),
    );
  }
  if (tally.received > 0) {
    parts.push(`${tally.received} ${tally.received === 1 ? "recibido" : "recibidos"}`);
  }
  if (tally.skipped > 0) parts.push(`${tally.skipped} este mes no`);

  return parts.join(" · ");
}

/**
 * What is left in the line, and how much of it needs nobody.
 *
 * The second half is the point: most of a month answers itself, and saying so
 * is what lets somebody close the app.
 */
export function upcomingLabel(
  upcoming: readonly BillOccurrence[],
  bills: readonly Bill[],
): string {
  const byId = new Map(bills.map((bill) => [bill.id, bill]));
  const modes = upcoming.map((each) => {
    const bill = byId.get(each.bill_id);

    return bill ? paymentMode(bill, each.due_on) : "manual";
  });
  const bank = modes.filter((mode) => mode === "bank").length;
  const automatic = modes.filter((mode) => mode === "automatic").length;

  const total = `${upcoming.length} ${upcoming.length === 1 ? "pendiente" : "pendientes"}.`;
  const alone = [
    bank > 0 ? `${bank} ${bank === 1 ? "lo marca" : "los marca"} tu banco` : null,
    automatic > 0
      ? `${automatic} ${automatic === 1 ? "se cobra solo" : "se cobran solos"}`
      : null,
  ].filter((part) => part !== null);

  return alone.length === 0
    ? total
    : `${total} ${alone.join(" y ")}, sin que hagas nada.`;
}

/** Who answers a pending charge, in the few words that fit beside its date. */
export function whoAnswers(occurrence: BillOccurrence, bill: Bill | undefined): string {
  const mode = bill ? paymentMode(bill, occurrence.due_on) : "manual";

  if (mode === "automatic") return "se cobra solo";

  return mode === "bank" ? "lo marca tu banco" : "lo marcas tú";
}

/**
 * Whether everything the month costs has been answered for, and some of it
 * paid. A month where everything was skipped is not a month somebody paid.
 */
export function isMonthPaid(view: BillsView): boolean {
  const outgoing = view.occurrences.filter((each) => each.direction === "outgoing");

  return outgoing.every(isSettled) && outgoing.some((each) => each.state === "paid");
}

/** The first charge after this month, as the server dated it. */
export function nextUp(
  view: BillsView,
): { bill: Bill; occurrence: BillOccurrence } | null {
  const ahead = view.bills.flatMap((bill) =>
    bill.next_occurrence &&
    !bill.frozen &&
    bill.direction === "outgoing" &&
    bill.next_occurrence.due_on > view.until
      ? [{ bill, occurrence: bill.next_occurrence }]
      : [],
  );

  return (
    ahead.sort((a, b) => a.occurrence.due_on.localeCompare(b.occurrence.due_on))[0] ??
    null
  );
}

/**
 * How many charges of a finished month nobody answered for. Frozen ones are
 * left out: the current month is already asking about that bill.
 */
export function unansweredIn(view: BillsView): number {
  const frozen = new Set(
    view.bills.filter((bill) => bill.frozen).map((bill) => bill.id),
  );

  return view.occurrences.filter(
    (each) => !isSettled(each) && !frozen.has(each.bill_id),
  ).length;
}

export type MonthChange = {
  settled: string[];
  reopened: string[];
  added: string[];
};

/** What moved between two readings of the same month, which is what is animated. */
export function changesBetween(before: BillsView, after: BillsView): MonthChange {
  const change: MonthChange = { settled: [], reopened: [], added: [] };
  if (before.since !== after.since) return change;

  const was = new Map(before.occurrences.map((each) => [keyOf(each), each]));

  for (const now of after.occurrences) {
    const key = keyOf(now);
    const old = was.get(key);

    if (!old) change.added.push(key);
    else if (!isSettled(old) && isSettled(now)) change.settled.push(key);
    else if (isSettled(old) && !isSettled(now)) change.reopened.push(key);
  }

  return change;
}

/** The bills in use and the ones set aside, each in the server's order. */
export function splitBills(bills: readonly Bill[]): { active: Bill[]; paused: Bill[] } {
  return {
    active: bills.filter((bill) => bill.status !== "paused"),
    paused: bills.filter((bill) => bill.status === "paused"),
  };
}

/** «diciembre», or «enero de 2027» once the year is not the one we are in. */
export function monthName(month: string, current: string): string {
  const full = monthLabel(month);

  return month.slice(0, 4) === current.slice(0, 4)
    ? (full.split(" ")[0] ?? full)
    : full;
}

export function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
