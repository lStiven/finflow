import type { UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";

/**
 * What one block of a screen shows, on its own.
 *
 * `waiting` has never had anything to show; `refreshing` still shows the last
 * answer while the next one comes; `failed` shows neither, because an old
 * figure under a new filter would be a wrong one.
 */
export type BlockState = "ready" | "refreshing" | "failed" | "waiting";

export function blockState({
  ready,
  held,
  failed,
}: {
  ready: boolean;
  held: boolean;
  failed: boolean;
}): BlockState {
  if (ready) return "ready";
  if (failed) return "failed";
  return held ? "refreshing" : "waiting";
}

export type Shown<T> = { state: BlockState; value: T | null; retry: () => void };

type Read = Pick<
  UseQueryResult<unknown>,
  "data" | "isError" | "dataUpdatedAt" | "refetch"
>;

/**
 * Holds the last whole answer of a block until the next one is whole.
 *
 * `keepPreviousData` holds each read apart, so a block of three would mix the
 * figures of two filters while they land. `value` carries what it was asked
 * for along with the answer, and both change together.
 */
export function useShown<T>(
  /** What it was asked for: a new one is a new answer. */
  asked: string,
  value: T | null,
  /** What it cannot be drawn without. */
  reads: readonly Read[],
  /** What it can: an answer here refreshes it, and a failure does not stop it. */
  extras: readonly Read[] = [],
): Shown<T> {
  const [held, setHeld] = useState<{ stamp: string; value: T } | null>(null);
  const stamp = [
    asked,
    ...[...reads, ...extras].map((read) => read.dataUpdatedAt),
  ].join("|");
  if (value !== null && held?.stamp !== stamp) setHeld({ stamp, value });

  const state = blockState({
    ready: value !== null,
    held: held !== null,
    failed: reads.some((read) => read.isError && read.data === undefined),
  });

  return {
    state,
    value: value ?? (state === "refreshing" ? (held?.value ?? null) : null),
    retry: () => {
      for (const read of reads) {
        if (read.data === undefined) void read.refetch();
      }
    },
  };
}
