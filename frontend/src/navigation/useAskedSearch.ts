import { useRouter } from "@tanstack/react-router";
import { useMemo, useSyncExternalStore } from "react";

/**
 * The filters somebody asked for, from the moment they asked.
 *
 * Like `useAddress`: the router publishes a new search together with the list
 * it draws, so a control that reads it only moves once the answer is here. Off
 * this path (another screen is on its way) it is what the list already shows.
 */
export function useAskedSearch<T>(
  path: string,
  shown: T,
  read: (raw: Record<string, unknown>) => T,
): T {
  const router = useRouter();
  const { history } = router;
  const href = useSyncExternalStore(history.subscribe, () => history.location.href);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `href` is the address the history is read at
  return useMemo(() => {
    const { pathname, search } = history.location;
    if (pathname.replace(/(.)\/+$/, "$1") !== path) return shown;
    return read(router.options.parseSearch?.(search) ?? {});
  }, [href, path, shown, read, history, router]);
}
