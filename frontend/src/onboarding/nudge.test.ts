import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InboxSetup } from "@/api/queries";
import { pendingOf, recallPending, rememberPending } from "@/onboarding/nudge";
import { NO_ACKS } from "@/onboarding/progress";
import { resolveOnboarding } from "@/onboarding/steps";

const ANA = "ana";
const setup = (ready: boolean): InboxSetup => ({
  address: "buzon+ana@finflow.local",
  current: null,
  gmail_filter: "",
  gmail_filter_terms: [],
  ready,
  unapproved_senders: [],
  steps: [{ key: "senders_approved", done: true, at: null }],
});

/** Node has no `window`; only `localStorage` is touched. */
function stubStorage(initial: Record<string, string> = {}, throws = false) {
  const store = new Map(Object.entries(initial));
  const guard = () => {
    if (throws) throw new Error("blocked");
  };
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => {
        guard();
        return store.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        guard();
        store.set(key, value);
      },
      removeItem: (key: string) => {
        guard();
        store.delete(key);
      },
    },
  });
}

describe("the setup notice", () => {
  beforeEach(() => stubStorage());

  it("says how much is done and what comes next", () => {
    expect(pendingOf(resolveOnboarding(setup(false), NO_ACKS))).toEqual({
      done: 1,
      total: 4,
      next: "address",
    });
  });

  it("has nothing to say once expenses arrive", () => {
    expect(pendingOf(resolveOnboarding(setup(true), NO_ACKS))).toBeNull();
  });

  it("is remembered per account, and forgotten when it is over", () => {
    const pending = { done: 1, total: 4, next: "address" } as const;
    rememberPending(ANA, pending);
    expect(recallPending(ANA)).toEqual(pending);
    expect(recallPending("otra")).toBeNull();

    rememberPending(ANA, null);
    expect(recallPending(ANA)).toBeNull();
  });

  it("reads anything it does not understand as nothing", () => {
    for (const raw of [
      "{",
      "null",
      "[]",
      '{"done":1,"total":4,"next":"otra"}',
      '{"done":"1","total":4,"next":"address"}',
    ]) {
      stubStorage({ "finflow.setup-notice.ana": raw });
      expect(recallPending(ANA)).toBeNull();
    }
  });

  it("does without storage", () => {
    stubStorage({}, true);
    expect(() => rememberPending(ANA, null)).not.toThrow();
    expect(recallPending(ANA)).toBeNull();
  });
});
