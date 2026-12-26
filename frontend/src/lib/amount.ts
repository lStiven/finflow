/**
 * An amount of money between what somebody types and what the API takes.
 *
 * It is text the whole way: nothing here turns it into a number to keep it, so
 * no cent is ever lost to a float.
 */

/**
 * A figure as somebody typed it, as the decimal the API takes, or null if it is
 * not one. Zero is a real answer to «¿cuánto tiene hoy?», and so is a minus on
 * an overdrawn account; whoever asks decides whether to accept them.
 */
export function decimalOf(raw: string): string | null {
  const trimmed = raw.trim();
  const minus = trimmed.startsWith("-");
  const typed = minus ? trimmed.slice(1) : trimmed;
  if (!/^[\d.,\s]*$/.test(typed)) return null;

  const decimal = typed.match(/,(\d{1,2})$/);
  const whole = (decimal ? typed.slice(0, -decimal[0].length) : typed).replace(
    /[.,\s]/g,
    "",
  );
  if (whole === "") return null;

  return `${minus ? "-" : ""}${whole}${decimal ? `.${decimal[1]}` : ""}`;
}

/**
 * What a check of its own should read: the decimal, or the text as it is, so
 * that an empty field still reads as empty and a wrong one as wrong.
 */
export function plainAmount(raw: string): string {
  return decimalOf(raw) ?? raw;
}

/**
 * An amount as somebody typed it, turned into what the API takes.
 *
 * A price, which may not be empty. The alerts card parses a floor, which may,
 * and keeps its own: folding them together would mean one of the two reading
 * "" as a real answer.
 */
export function parseAmount(raw: string): string | null {
  const amount = decimalOf(raw);

  // Nothing is refused by the server too; refusing it here is what keeps a form
  // from asking twice.
  return amount !== null && Number(amount) > 0 ? amount : null;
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
 * The same text with a comma where a dot was put in as the decimal one.
 *
 * Only what has just been put in can tell: «12.50» pasted is twelve and a half,
 * while the «1.25» left by deleting the end of «1.250» is a hundred and
 * twenty-five. Somebody writing their own thousands loses nothing, because a
 * third digit after the comma turns it back into a dot.
 */
function withDecimalComma(raw: string, caret: number, inserted: string | null): string {
  const only = (text: string) => text.replace(/[^\d.,]/g, "");
  const added = only(inserted ?? "");
  const left = raw.slice(0, caret);
  const dot = left.lastIndexOf(".");
  if (!/\.\d{0,2}$/.test(added) || !only(left).endsWith(added)) return raw;
  if (!/^\d{0,2}$/.test(only(raw.slice(dot + 1)))) return raw;

  return `${raw.slice(0, dot)},${raw.slice(dot + 1)}`;
}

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
  inserted = null,
  undo = null,
}: {
  before: string;
  raw: string;
  caret: number;
  /** Deleted with Supr: the digit after the caret, not the one before it. */
  forward?: boolean;
  /** What this keystroke or paste put in, if it put something in. */
  inserted?: string | null;
  undo?: AmountEdit["undo"];
}): AmountEdit {
  const right = raw.slice(caret);

  // A second separator after the cents says nothing: read as grouping, it would
  // turn «12,50» into «1.250».
  if (/^[.,]$/.test(inserted ?? "") && /,/.test(raw.slice(0, caret - 1) + right)) {
    return { value: before, behind: counted(right), undo };
  }

  const read = withDecimalComma(raw, caret, inserted);
  const left = read.slice(0, caret);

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

  const value = typeAmount(read);
  const third = /,\d{2}$/.test(before) && read.slice(0, -1) === before;

  return {
    value,
    behind: counted(right),
    undo: third && !value.includes(",") ? { from: before, to: value } : null,
  };
}

/** The same keystroke where the figure may be below zero: the minus is kept. */
export function editSignedAmount({
  before,
  raw,
  caret,
  inserted = null,
  ...rest
}: Parameters<typeof editAmount>[0]): AmountEdit {
  const minus = raw.trimStart().startsWith("-");
  const skipped = minus ? raw.indexOf("-") + 1 : 0;
  const next = editAmount({
    before: before.replace("-", ""),
    raw: raw.slice(skipped),
    caret: Math.max(0, caret - skipped),
    inserted: inserted?.replace("-", "") ?? null,
    ...rest,
  });

  return minus ? { ...next, value: `-${next.value}` } : next;
}

/**
 * The stored amount, back in the shape a field shows.
 *
 * To the cent: the server keeps longer tails, and «18.500,125» would be read
 * back as eighteen million.
 */
export function formatAmountInput(amount: string): string {
  const [whole = "", cents = ""] = toTheCent(amount).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

  return Number(cents) > 0 ? `${grouped},${cents}` : grouped;
}

/** Half away from zero, on the digits themselves. */
function toTheCent(amount: string): string {
  const [whole = "", cents = ""] = amount.split(".");
  if (cents.length <= 2) return amount;

  const minus = whole.startsWith("-");
  const digits = BigInt(whole.replace("-", "") + cents.slice(0, 2));
  const rounded = String(digits + (cents.charAt(2) >= "5" ? 1n : 0n)).padStart(3, "0");
  const sign = minus && Number(rounded) > 0 ? "-" : "";

  return `${sign}${rounded.slice(0, -2)}.${rounded.slice(-2)}`;
}
