type Rows = { total: number; transactions: { id: string }[] };

/**
 * A page of movements without the ones just erased, and counting them no more.
 *
 * Everything cached about movements comes through here, a single one's detail
 * included, so what is not a page is handed back untouched.
 */
export function withoutErased<T>(cached: T, erased: readonly string[]): T {
  if (!isPage(cached)) return cached;

  const transactions = cached.transactions.filter(({ id }) => !erased.includes(id));
  const gone = cached.transactions.length - transactions.length;

  return gone === 0 ? cached : { ...cached, transactions, total: cached.total - gone };
}

function isPage(cached: unknown): cached is Rows {
  return (
    typeof cached === "object" &&
    cached !== null &&
    "total" in cached &&
    "transactions" in cached &&
    Array.isArray(cached.transactions)
  );
}
