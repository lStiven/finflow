import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { AppShell } from "@/components/AppShell";

/**
 * Every screen that needs somebody signed in, under one guard and one frame.
 *
 * The frame outlives the screens inside it, so the panel stays put while they
 * change and is still there when one of them fails. `login`, `recuperar` and
 * `restablecer` sit outside this folder: that is what keeps the panel off them.
 */
export const Route = createFileRoute("/_app")({
  // Not split off: until the frame arrives there is nowhere to draw a wait.
  codeSplitGroupings: [],
  beforeLoad: ({ context }) => {
    if (!context.session) throw redirect({ to: "/login" });
  },
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
});
