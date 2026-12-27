/**
 * What this browser keeps about one person, and forgetting it.
 *
 * Everything the app remembers for somebody — views, seen alerts, hints,
 * notices — is under `finflow.<what>.<user id>`, so the id is enough to find
 * it all, including what a later screen adds without telling anybody here.
 * What belongs to somebody else who signs in on this same browser ends in
 * another id and stays.
 */

export function keysOf(userId: string, keys: readonly string[]): string[] {
  return keys.filter((key) => key.startsWith("finflow.") && key.endsWith(`.${userId}`));
}

export function forgetPerson(userId: string, storages: readonly Storage[]): void {
  for (const storage of storages) {
    // Listed whole before removing: the indexes move as keys go.
    const keys = Array.from({ length: storage.length }, (_, at) => storage.key(at));
    for (const key of keysOf(
      userId,
      keys.filter((name) => name !== null),
    )) {
      storage.removeItem(key);
    }
  }
}

/** `forgetPerson` here. Storage that throws holds nothing to forget. */
export function forgetPersonHere(userId: string): void {
  for (const open of [() => window.localStorage, () => window.sessionStorage]) {
    try {
      forgetPerson(userId, [open()]);
    } catch {
      // Private windows throw instead of answering.
    }
  }
}
