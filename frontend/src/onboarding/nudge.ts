/**
 * What the setup notice said last, so it can be there from the first frame.
 *
 * The answer comes from the API, after the screen, and a notice that arrives
 * late pushes everything under it down. Only the notice reads this: whatever
 * decides something waits for the real answer, which also corrects this one.
 */

import { type OnboardingState, STAGES, type StageId } from "@/onboarding/steps";

export type Pending = { done: number; total: number; next: StageId };

/** What is left to connect, or nothing once there is nothing left. */
export function pendingOf(state: OnboardingState): Pending | null {
  if (state.complete || !state.current) return null;
  return { done: state.doneCount, total: state.total, next: state.current };
}

/** Per account: two people sharing a laptop have not connected the same. */
function keyFor(userId: string): string {
  return `finflow.setup-notice.${userId}`;
}

export function recallPending(userId: string): Pending | null {
  try {
    const raw = window.localStorage.getItem(keyFor(userId));
    const kept = raw ? (JSON.parse(raw) as Partial<Pending> | null) : null;
    const next = STAGES.find((stage) => stage === kept?.next);
    if (!next || !Number.isInteger(kept?.done) || !Number.isInteger(kept?.total)) {
      return null;
    }
    return { done: Number(kept?.done), total: Number(kept?.total), next };
  } catch {
    // Storage blocked, or something unreadable in it: it only arrives late.
    return null;
  }
}

export function rememberPending(userId: string, pending: Pending | null): void {
  try {
    if (pending) {
      window.localStorage.setItem(keyFor(userId), JSON.stringify(pending));
    } else {
      window.localStorage.removeItem(keyFor(userId));
    }
  } catch {
    // Same cost: next time it arrives with the answer.
  }
}
