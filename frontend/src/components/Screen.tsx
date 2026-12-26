import { useRouterState } from "@tanstack/react-router";
import { type ReactNode, useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { DESTINATIONS } from "@/navigation/destinations";
import { type Entrance, entrance } from "@/navigation/entrance";
import { useAddress } from "@/navigation/useAddress";

/** Under this a wait is not a wait, and a skeleton would only be a flash. */
export const SLOW_MS = 250;

/** An index route matches as «/cuentas/» what the address calls «/cuentas». */
const plain = (pathname: string) => pathname.replace(/(.)\/+$/, "$1");

/**
 * The screen inside the frame: how it comes in, and what holds its place while
 * the next one is on its way.
 *
 * It only looks at the path. A filter changes the search and not the path, so
 * filtering neither replays the entrance nor puts a skeleton over the list —
 * which is why this is here and not in the router's own pending component: the
 * router cannot tell those two apart.
 */
export function Screen({ children }: { children: ReactNode }) {
  const asked = plain(useAddress());
  const route = useRouterState({ select: (s) => s.matches.at(-1)?.routeId ?? "" });
  const path = useRouterState({
    select: (s) => plain(s.matches.at(-1)?.pathname ?? s.location.pathname),
  });

  const [shown, setShown] = useState<{ route: string; path: string; how: Entrance }>({
    route,
    path,
    how: "rise",
  });
  if (shown.path !== path || shown.route !== route) {
    setShown({ route, path, how: entrance(shown.path, path) });
  }

  // The path alone is not enough: an address that matches nothing further in
  // keeps its parent's, and would wait for good.
  const loading = useRouterState({ select: (s) => s.isLoading });
  const waiting = loading && asked !== path;
  const [slow, setSlow] = useState(false);
  if (slow && !waiting) setSlow(false);

  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => {
      // The router noted where the old screen was before it left it.
      window.scrollTo(0, 0);
      setSlow(true);
    }, SLOW_MS);
    return () => window.clearTimeout(timer);
  }, [waiting]);

  return (
    <>
      {slow ? <ScreenSkeleton path={asked} /> : null}
      {/* Keyed by route: a new screen is new markup anyway, and the key is what
          plays its entrance once. */}
      <div key={shown.route} hidden={slow} className={shown.how}>
        {children}
      </div>
    </>
  );
}

/** The router's own wait, on the very first load, when there is no frame's yet. */
export function FirstScreen() {
  const path = plain(useAddress());
  const framed = useFramed();

  return framed ? <ScreenSkeleton path={path} /> : null;
}

/** Whether the panel is around this, which the login's own waits are not. */
export function useFramed(): boolean {
  return useRouterState({
    select: (s) => s.matches.some((match) => match.routeId === "/_app"),
  });
}

/** The next screen's shape. A section says its name: that much is known already. */
function ScreenSkeleton({ path }: { path: string }) {
  const title = DESTINATIONS.find(({ to }) => to === path)?.label;

  return (
    <div className="fade-in flex flex-col gap-6" data-screen-skeleton>
      <div className="flex min-h-11 items-center">
        {title ? (
          <p className="font-semibold text-2xl tracking-tight">{title}</p>
        ) : (
          <Bone className="h-7 w-48" />
        )}
      </div>
      <Bone className="h-28 rounded-card" />
      <Bone className="h-72 rounded-card" />
      <p role="status" className="sr-only">
        Cargando{title ? ` ${title}` : ""}…
      </p>
    </div>
  );
}

function Bone({ className }: { className: string }) {
  return (
    <div
      aria-hidden
      className={cn("shimmer rounded-lg bg-surface-raised", className)}
    />
  );
}
