import { useRouter } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";

/**
 * The path somebody asked for, from the moment they asked.
 *
 * Read off the history and not off the router's state: the router publishes a
 * new location together with the screen it draws, so whatever follows it only
 * answers a tap once the next screen is ready.
 */
export function useAddress(): string {
  const { history } = useRouter();

  return useSyncExternalStore(history.subscribe, () => history.location.pathname);
}
