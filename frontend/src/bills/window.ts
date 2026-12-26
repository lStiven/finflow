/** The API refuses a wider window than this. */
const WIDEST_BILL_WINDOW_DAYS = 400;

/**
 * The days bills are asked for to cover a stretch: a month more on each side,
 * as far as the API reaches. `since` past `from` means it does not cover it.
 */
export function billWindow(from: string, to: string): { since: string; until: string } {
  const day = 86_400_000;
  const until = Date.parse(`${to}T00:00:00Z`) + 31 * day;
  const since = Math.max(
    Date.parse(`${from}T00:00:00Z`) - 31 * day,
    until - (WIDEST_BILL_WINDOW_DAYS - 1) * day,
  );
  const iso = (at: number) => new Date(at).toISOString().slice(0, 10);
  return { since: iso(since), until: iso(until) };
}
