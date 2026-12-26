import { useState } from "react";

/**
 * The last thing there was, once there is nothing.
 *
 * For a panel that folds away because its subject is gone: without it there
 * would be nothing left inside to see folding. For plain data only.
 */
export function useLast<T>(value: T | null | undefined): T | null {
  const [last, setLast] = useState<T | null>(value ?? null);
  // By content: most of these are worked out again on every render, and a new
  // copy of the same thing is not a new thing.
  if (
    value !== null &&
    value !== undefined &&
    JSON.stringify(value) !== JSON.stringify(last)
  ) {
    setLast(value);
  }
  return value ?? last;
}
