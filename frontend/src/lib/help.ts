/**
 * Which screens' «Cómo funciona» somebody has already opened, and how much is
 * left of the hint that points at it. The help itself never opens on its own.
 *
 * In the browser, per account, like the connect guide's acknowledgements and
 * for the same reason: "I read this" is a claim nothing on the server can
 * check, so it does not belong next to facts the server proves. The cost is
 * accepted — another browser hints at each one once more, and it never replays
 * a real step.
 */

/** Per account: two people on one laptop must not inherit each other's reads. */
function keyFor(userId: string): string {
  return `finflow.help.${userId}`;
}

/** What was stored, read defensively: anything odd degrades to "seen nothing". */
export function parseSeen(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === "string")
      : [];
  } catch {
    return [];
  }
}

/** The list with one more screen in it, never twice. */
export function withSeen(seen: readonly string[], id: string): string[] {
  return seen.includes(id) ? [...seen] : [...seen, id];
}

export function hasSeenHelp(userId: string, id: string): boolean {
  try {
    return parseSeen(window.localStorage.getItem(keyFor(userId))).includes(id);
  } catch {
    // A private window throws instead of answering. `readHints` stays quiet for
    // the same reason, so nothing hints forever.
    return false;
  }
}

export function markHelpSeen(userId: string, id: string): void {
  try {
    const seen = parseSeen(window.localStorage.getItem(keyFor(userId)));
    window.localStorage.setItem(keyFor(userId), JSON.stringify(withSeen(seen, id)));
  } catch {
    // Not remembered: the worst case is a hint for something already read.
  }
}

/** Visits to a screen before its dot gives up on somebody who ignores it. */
export const HINT_VISITS = 3;

/** One screen's hint: how often it was there, and whether the ring was spent. */
export type Hint = { visits: number; rang: boolean };

const hintKeyFor = (userId: string) => `finflow.help-hint.${userId}`;
/** In `sessionStorage`: at most one ring per sitting, whichever screen gets it. */
const rangKeyFor = (userId: string) => `finflow.help-rang.${userId}`;

/** Read as defensively as `parseSeen`: an entry that is not a hint is no entry. */
export function parseHints(raw: string | null): Record<string, Hint> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const hints: Record<string, Hint> = {};
    for (const [id, entry] of Object.entries(parsed)) {
      const { visits, rang } = (entry ?? {}) as Partial<Hint>;
      if (typeof visits === "number") hints[id] = { visits, rang: rang === true };
    }
    return hints;
  } catch {
    return {};
  }
}

/** The dot stays until the help is opened, or until it has been ignored enough. */
export function wantsDot(seen: boolean, hint: Hint | undefined): boolean {
  return !seen && (hint?.visits ?? 0) < HINT_VISITS;
}

/** The ring is for a screen nobody has pointed at, once in a sitting. */
export function wantsRing(
  seen: boolean,
  hint: Hint | undefined,
  rangThisSession: boolean,
): boolean {
  return wantsDot(seen, hint) && !hint?.rang && !rangThisSession;
}

function readHints(userId: string): Record<string, Hint> | null {
  try {
    return parseHints(window.localStorage.getItem(hintKeyFor(userId)));
  } catch {
    return null;
  }
}

function writeHint(userId: string, id: string, hint: Hint): boolean {
  try {
    const hints = { ...readHints(userId), [id]: hint };
    window.localStorage.setItem(hintKeyFor(userId), JSON.stringify(hints));
    return true;
  } catch {
    return false;
  }
}

/** Without a memory to count in, there is no hint: it would never stop. */
export function shouldDot(userId: string, id: string): boolean {
  const hints = readHints(userId);
  return hints !== null && wantsDot(hasSeenHelp(userId, id), hints[id]);
}

export function countVisit(userId: string, id: string): void {
  const hint = readHints(userId)?.[id];
  // No further than the limit: past it the number says nothing.
  const visits = Math.min((hint?.visits ?? 0) + 1, HINT_VISITS);
  writeHint(userId, id, { visits, rang: hint?.rang ?? false });
}

/** Spends the ring and says whether there was one to spend. */
export function takeRing(userId: string, id: string): boolean {
  const hint = readHints(userId)?.[id];
  try {
    const spent = window.sessionStorage.getItem(rangKeyFor(userId)) !== null;
    if (!wantsRing(hasSeenHelp(userId, id), hint, spent)) return false;
    window.sessionStorage.setItem(rangKeyFor(userId), id);
  } catch {
    return false;
  }
  return writeHint(userId, id, { visits: hint?.visits ?? 0, rang: true });
}
