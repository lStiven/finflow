/** One thing on a list, or the place of one that has just left it. */
export type Row<T> = { item: T; leaving: boolean };

/**
 * The list as it is now, with whatever has just left still in its place.
 *
 * Something gone is kept after the neighbour it had above, so that it folds
 * away where it was seen and what follows closes the gap.
 */
export function withLeavers<T>(
  before: readonly Row<T>[],
  now: readonly T[],
  keyOf: (item: T) => string,
): Row<T>[] {
  const here = new Set(now.map(keyOf));
  const rows: Row<T>[] = now.map((item) => ({ item, leaving: false }));

  before.forEach(({ item }, index) => {
    if (here.has(keyOf(item))) return;
    const above = before[index - 1];
    const at = above
      ? rows.findIndex((row) => keyOf(row.item) === keyOf(above.item))
      : -1;
    rows.splice(at + 1, 0, { item, leaving: true });
  });

  return rows;
}
