/**
 * What somebody just did to a movement, for the screen they land on next.
 *
 * Kept in memory and not in the address: a reload, or coming back here
 * tomorrow, must not announce it again.
 */

type Entered = { id: string; told: boolean };

let entered: Entered | null = null;
let deleted: string | null = null;

export function noteEntered(id: string): void {
  entered = { id, told: false };
}

/** Whether this movement was entered a moment ago and nobody has said so yet. */
export function wasJustEntered(id: string): boolean {
  return entered?.id === id && !entered.told;
}

/** The movement's own screen has said it. The list has yet to point at the row. */
export function toldEntered(id: string): void {
  if (entered?.id === id) entered.told = true;
}

export function noteDeleted(what: string): void {
  deleted = what;
}

export type Outcome = { enteredId: string | null; deleted: string | null };

export function readOutcome(): Outcome {
  return { enteredId: entered?.id ?? null, deleted };
}

export function forgetOutcome(): void {
  entered = null;
  deleted = null;
}
