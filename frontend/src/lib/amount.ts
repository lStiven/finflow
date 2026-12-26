/**
 * An amount of money between what somebody types and what the API takes.
 *
 * It is text the whole way: nothing here turns it into a number to keep it, so
 * no cent is ever lost to a float.
 */

/**
 * An amount as somebody typed it, turned into what the API takes.
 *
 * A price, which may not be empty. The alerts card parses a floor, which may,
 * and keeps its own: folding them together would mean one of the two reading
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

  // Nothing is refused by the server too; refusing it here is what keeps a form
  // from asking twice.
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
