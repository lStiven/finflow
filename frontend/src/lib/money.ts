/**
 * Money, as the API hands it over: a decimal string, never a number.
 *
 * `Intl.NumberFormat.format` accepts a string and formats it at full
 * precision, so nothing here ever needs `Number()` or `parseFloat`. That is
 * the whole point — a float loses cents, and this is a ledger.
 *
 * There is deliberately no `add`/`subtract`: the API already returns period
 * totals pre-summed in `GET /financial/summary`, so the client has nothing to
 * add up. If that ever changes, reach for a decimal library rather than
 * teaching this module arithmetic it cannot do safely.
 */

const LOCALE = "es-CO";

/** Currencies whose smallest unit makes decimals noise rather than precision. */
const WHOLE_UNIT_CURRENCIES = new Set(["COP", "CLP", "JPY", "KRW", "PYG", "VND"]);

function fractionDigits(currency: string): number {
  return WHOLE_UNIT_CURRENCIES.has(currency.toUpperCase()) ? 0 : 2;
}

/**
 * The decimal string, narrowed to what `Intl.NumberFormat` accepts.
 *
 * TypeScript types that overload as a template literal (`${number}`), which no
 * plain `string` satisfies, so a cast is unavoidable. It is guarded rather
 * than blind: `format` throws a RangeError on anything non-numeric, and one
 * odd field from the API should not take a whole screen of balances down with
 * it.
 */
function asNumeric(amount: string): Intl.StringNumericLiteral | null {
  const trimmed = amount.trim();
  return /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(trimmed)
    ? (trimmed as Intl.StringNumericLiteral)
    : null;
}

/**
 * Format, or say what the server said.
 *
 * Both inputs are untrusted in the same way: `amount` and `currency` are
 * plain strings in the OpenAPI contract, and `Intl.NumberFormat` throws a
 * RangeError on a malformed currency code just as it does on a non-numeric
 * amount. Constructing the formatter inside the guard is what makes the
 * promise above true for both — a bad currency degrades to "919500 XYZ"
 * rather than unmounting the dashboard.
 */
function format(
  amount: string,
  currency: string,
  options: Intl.NumberFormatOptions,
): string {
  const numeric = asNumeric(amount);
  if (numeric === null) return currency ? `${amount} ${currency}` : amount;

  const digits = fractionDigits(currency);
  try {
    return new Intl.NumberFormat(LOCALE, {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      ...options,
    }).format(numeric);
  } catch {
    // A currency code the runtime rejects. The figure is still worth showing,
    // and showing it with the raw code is more honest than hiding it.
    const plain = new Intl.NumberFormat(LOCALE, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      ...options,
      style: "decimal",
    }).format(numeric);
    return currency ? `${plain} ${currency}` : plain;
  }
}

export function formatMoney(amount: string, currency: string): string {
  return format(amount, currency, {});
}

/** Same, with an explicit `+` on positives — for a net that can go either way. */
export function formatSignedMoney(amount: string, currency: string): string {
  return format(amount, currency, { signDisplay: "exceptZero" });
}

/** Sign of a decimal string, read from the text. No parsing, no rounding. */
export function signOf(amount: string): -1 | 0 | 1 {
  const trimmed = amount.trim();
  if (trimmed.startsWith("-")) return /[1-9]/.test(trimmed) ? -1 : 0;
  return /[1-9]/.test(trimmed) ? 1 : 0;
}

export function isZero(amount: string): boolean {
  return signOf(amount) === 0;
}

/** Enough places for any currency the API sends; more are refused, not rounded. */
const SCALE = 6;

function toScaled(amount: string): bigint | null {
  const numeric = asNumeric(amount);
  if (numeric === null) return null;

  const negative = numeric.startsWith("-");
  const [whole = "", fraction = ""] = numeric.replace(/^[+-]/, "").split(".");
  if (fraction.length > SCALE) return null;

  const scaled = BigInt(`${whole || "0"}${fraction.padEnd(SCALE, "0")}`);
  return negative ? -scaled : scaled;
}

function fromScaled(value: bigint): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(SCALE + 1, "0");
  const whole = digits.slice(0, -SCALE);
  const fraction = digits.slice(-SCALE).replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

/**
 * `left - right` between two decimal strings, exactly, or null when either is
 * not one.
 *
 * Unlike `percentChange` the result is a figure somebody reads ("$795.000 más
 * que octubre"), so it goes through integers, never floats.
 */
export function differenceOf(left: string, right: string): string | null {
  const a = toScaled(left);
  const b = toScaled(right);
  return a === null || b === null ? null : fromScaled(a - b);
}

/**
 * Decimal strings added up exactly, or null when any of them is not one.
 *
 * For amounts of one currency: this app has no rate to add two with.
 */
export function sumOf(amounts: readonly string[]): string | null {
  let total = 0n;

  for (const amount of amounts) {
    const scaled = toScaled(amount);
    if (scaled === null) return null;
    total += scaled;
  }

  return fromScaled(total);
}

/**
 * The mean of decimal strings of one currency, to the cent, or null when there
 * are none or one is not a figure.
 *
 * Integers all the way and rounded once, half away from zero, so an average
 * read beside the amounts it is made of can be checked against them.
 */
export function averageOf(amounts: readonly string[]): string | null {
  const total = sumOf(amounts);
  return total === null ? null : dividedBy(total, amounts.length);
}

/** A decimal string over a whole number, to the cent; null for less than one. */
export function dividedBy(amount: string, parts: number): string | null {
  return shareOf(amount, 1, parts);
}

/**
 * `amount × part ÷ whole`, to the cent: what «five days at this pace» comes to.
 *
 * One division at the end, so a daily rate is never rounded first and then
 * multiplied by its own error.
 */
export function shareOf(amount: string, part: number, whole: number): string | null {
  const scaled = toScaled(amount);
  if (scaled === null || !Number.isInteger(part) || part < 0) return null;
  if (!Number.isInteger(whole) || whole < 1) return null;

  const cent = 10n ** BigInt(SCALE - 2) * BigInt(whole);
  const cents = halfAway(scaled * BigInt(part), cent);
  const digits = (cents < 0n ? -cents : cents).toString().padStart(3, "0");
  return `${cents < 0n ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** To the nearest multiple of a whole `unit`: how an estimate should read. */
export function roundedTo(amount: string, unit: number): string | null {
  const scaled = toScaled(amount);
  if (scaled === null || !Number.isInteger(unit) || unit < 1) return null;
  const step = 10n ** BigInt(SCALE) * BigInt(unit);
  return fromScaled(halfAway(scaled, step) * step);
}

/** Integer division rounded half away from zero. */
function halfAway(value: bigint, by: bigint): bigint {
  const size = value < 0n ? -value : value;
  const rounded = (size * 2n + by) / (by * 2n);
  return value < 0n ? -rounded : rounded;
}

/** -1, 0 or 1 as `left` is less than, equal to or more than `right`. */
export function compareAmounts(left: string, right: string): -1 | 0 | 1 {
  return signOf(differenceOf(left, right) ?? "0");
}

export type BalanceReading = {
  /** The figure, formatted. */
  text: string;
  tone: "positive" | "negative" | "neutral";
  /** What the figure means for this account, e.g. "Debes" or "Disponible". */
  label: string;
};

/**
 * How a balance should read for the account holding it.
 *
 * A liability's balance is positive when money is owed — `"158800"` on a
 * credit card means *you owe 158.800*, not that you have it. Showing that
 * with the sign flipped is the fastest way to make a finance app lie, so the
 * decision lives here and only here: the caption travels with the tone
 * because a screen that derives its own label from `category` will sooner or
 * later caption a paid-off card "Debes" beside a zero.
 */
export function describeBalance(
  balance: string,
  currency: string,
  category: "asset" | "liability" | string,
): BalanceReading {
  const text = formatMoney(balance, currency);
  const sign = signOf(balance);

  if (category === "liability") {
    if (sign === 0) return { text, tone: "neutral", label: "Al día" };
    // Negative on a liability means the account is overpaid — real, and worth
    // reading as money in your favour rather than as a mistake.
    return sign > 0
      ? { text, tone: "negative", label: "Debes" }
      : { text, tone: "positive", label: "A favor" };
  }

  if (sign < 0) {
    // An asset can go negative legitimately when no opening balance was
    // declared: the history is incomplete, not wrong.
    return { text, tone: "negative", label: "Sin saldo inicial" };
  }
  return {
    text,
    tone: sign === 0 ? "neutral" : "positive",
    label: "Disponible",
  };
}

/**
 * A decimal string as a float, for geometry only — never for display.
 *
 * The rule everywhere else in this module is that money stays a string,
 * because a float loses cents. A pie slice is the one place that genuinely
 * needs a ratio, and an error of 1e-15 in an angle is not observable on a
 * screen. Every figure drawn *beside* the chart still comes from the original
 * string, so nothing a person reads has been through this.
 */
export function toChartValue(amount: string): number {
  const value = Number(amount);
  return Number.isFinite(value) ? Math.abs(value) : 0;
}

/**
 * Percentage change between two decimal strings, or null when it cannot be one.
 *
 * A baseline of zero has no percentage — "up 100%" from nothing is a
 * fabrication, and the screens show a plain caption instead. Like
 * `toChartValue` this goes through floats, and for the same reason: the
 * result is a rounded badge, not a figure anyone reconciles.
 */
export function percentChange(previous: string, current: string): number | null {
  const before = Number(previous);
  const after = Number(current);
  if (!Number.isFinite(before) || !Number.isFinite(after)) return null;
  if (before === 0) return null;
  return ((after - before) / Math.abs(before)) * 100;
}
