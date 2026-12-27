/**
 * The frame every signed-in screen sits in. `routes/_app.tsx` draws it once and
 * swaps the screens inside it, which is what lets one mark travel from section
 * to section instead of being redrawn in each.
 *
 * One route tree, two presentations of the same navigation: a rail on the
 * left from `lg` up, a bar along the bottom below it. They are not two
 * layouts sharing a name — the bar is thumb-reachable and fits three
 * destinations beside the action, the rail fits every one of them with room
 * for a label.
 *
 * What the bar cannot fit is not dropped, it is one tap away in `MoreSheet`.
 * The difference matters: dropping it is what this file used to do, and
 * Reportes and Comercios were then reachable on a phone only by typing the
 * address. `navigation/destinations.ts` holds the split, and a test holds the
 * rule that nothing may fall out of both lists.
 */

import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  BookOpen,
  ChevronRight,
  LogOut,
  Menu,
  Plug,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { type Profile, profileQuery } from "@/api/queries";
import { useAuth } from "@/auth/AuthContext";
import { AlertsBell } from "@/components/AlertsCenter";
import { BetaMark } from "@/components/BetaMark";
import { Logo } from "@/components/Logo";
import { ModelPauseBanner } from "@/components/ModelPauseBanner";
import { NeonBackdrop } from "@/components/NeonBackdrop";
import { OnboardingNudge } from "@/components/OnboardingNudge";
import { ReadyDialog } from "@/components/ReadyDialog";
import { Screen } from "@/components/Screen";
import { Sheet } from "@/components/ui/Sheet";
import { WelcomeDialog } from "@/components/WelcomeDialog";
import { cn } from "@/lib/cn";
import type { Destination } from "@/navigation/destinations";
import {
  BAR,
  BAR_SIZE,
  barCell,
  DESTINATIONS,
  OVERFLOW,
  railRow,
} from "@/navigation/destinations";
import { useAddress } from "@/navigation/useAddress";
import { useOpenHere } from "@/navigation/useOpenHere";
import { useOnboarding } from "@/onboarding/useOnboarding";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh lg:flex">
      <NeonBackdrop variant="ambient" />
      <Rail />
      {/* Clipped: a screen that comes in sideways must not widen the page. */}
      <div className="min-w-0 flex-1 overflow-x-clip">
        <main className="mx-auto w-full max-w-6xl px-4 pt-6 pb-32 sm:px-6 lg:px-10 lg:pt-10 lg:pb-16">
          <ModelPauseBanner />
          <OnboardingNudge />
          <div className="relative">
            <AlertsBell placement="title" />
            <Screen>{children}</Screen>
          </div>
        </main>
      </div>
      <Bar />
      <WelcomeDialog />
      <ReadyDialog />
    </div>
  );
}

/** One row of the rail or of the sheet: the same height, so one mark fits all. */
const ROW =
  "press press-wide relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm hover:text-text";
const ROW_ON = "font-medium text-text";
const ROW_OFF = "text-muted";

/** What says «this one», wherever it is drawn. */
const MARK = "border border-accent/25 from-accent/20 via-violet/12";

/** Whether the guide's entry is still the setup, which decides what it is called. */
function useConnecting(): { done: number; total: number } | null {
  const { state } = useOnboarding();

  return state && !state.complete
    ? { done: state.doneCount, total: state.total }
    : null;
}

/**
 * The guide's own entry, which changes meaning rather than disappearing.
 *
 * While the setup is open it is the one thing to finish, so it points
 * straight at it and carries a dot. Once expenses are arriving there is
 * nothing left to do, and it becomes the way into every explanation — the
 * connection walkthrough among them, one click further in. Two entries would
 * be one asking for something nobody has left to do.
 */
function ConnectLink({
  className,
  active,
  onNavigate,
}: {
  className: string;
  active: boolean;
  onNavigate?: () => void;
}) {
  const connecting = useConnecting();
  const Icon = connecting ? Plug : BookOpen;

  return (
    <Link
      to={connecting ? "/conectar" : "/guias"}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={className}
    >
      <Icon className="size-4 shrink-0" />
      {connecting ? "Conectar" : "Guías"}
      {connecting ? (
        <span className="tabular ml-auto flex items-center gap-2 text-accent text-xs">
          {connecting.done}/{connecting.total}
          <Dot className="static" />
        </span>
      ) : null}
    </Link>
  );
}

/** The unfinished-setup mark: small, and never on its own without a count. */
function Dot({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("absolute size-1.5 rounded-full bg-accent", className)}
    />
  );
}

/** Home, as on every other site: the mark is the way back to the summary. */
function Wordmark({ className }: { className?: string }) {
  return (
    <Link
      to="/"
      aria-label="Finflow, ir al resumen"
      className={cn(
        "press flex min-h-11 items-center gap-2 rounded-xl hover:opacity-85",
        className,
      )}
    >
      <Logo className="size-8" />
      <span className="text-base font-semibold tracking-tight">Finflow</span>
    </Link>
  );
}

function Rail() {
  const row = railRow(useAddress(), useConnecting() !== null);

  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-6 overflow-y-auto border-line border-r bg-surface px-4 py-6 lg:flex">
      <div className="flex items-center justify-between gap-2">
        <Wordmark className="px-2" />
        <AlertsBell placement="rail" />
      </div>

      <nav aria-label="Secciones" className="relative flex flex-col gap-1">
        {/* One mark for the whole list, moved to the row that is current. It
            follows the address and not the screen, so it answers the tap even
            while the screen is still on its way. */}
        <span
          aria-hidden
          data-nav-mark
          data-on={row !== -1}
          style={{ "--row": Math.max(row, 0) } as CSSProperties}
          className={cn(
            MARK,
            "nav-mark absolute inset-x-0 top-0 h-11 translate-y-[calc(var(--row)*3rem)] rounded-xl bg-gradient-to-r to-transparent",
          )}
        />
        {DESTINATIONS.map(({ label, icon: Icon, to }, index) => (
          <Link
            key={label}
            to={to}
            activeOptions={{ exact: to === "/" }}
            className={cn(ROW, index === row ? ROW_ON : ROW_OFF)}
          >
            <Icon className="size-4 shrink-0" />
            {label}
          </Link>
        ))}
        <ConnectLink
          active={row === DESTINATIONS.length}
          className={cn(ROW, row === DESTINATIONS.length ? ROW_ON : ROW_OFF)}
        />
      </nav>

      <div className="mt-auto flex flex-col gap-3 border-line border-t pt-4">
        <div className="flex flex-col gap-1">
          <Link
            to="/configuracion"
            className={cn(ROW, "border border-transparent hover:bg-surface-raised")}
            activeProps={{
              className: cn(ROW_ON, "border-accent/25 bg-surface-raised"),
            }}
            inactiveProps={{ className: ROW_OFF }}
          >
            <SlidersHorizontal className="size-4 shrink-0" />
            Configuración
          </Link>
          <div className="flex items-center gap-1">
            <AccountLink />
            <SignOutButton />
          </div>
        </div>
        <BetaMark className="px-3 pb-1" />
      </div>
    </aside>
  );
}

/**
 * Who is signed in, and the way into their account.
 *
 * A plain `useQuery`, not the suspense form: the shell frames every screen,
 * and a name is not worth holding one back. Until it arrives — or if it never
 * does — the row still works as the link to the account screen.
 */
function AccountLink() {
  const { data: profile } = useQuery(profileQuery);

  return (
    <Link
      to="/perfil"
      className="press press-wide flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 text-left hover:bg-surface-raised"
      activeProps={{ className: "border-accent/25 bg-surface-raised" }}
    >
      <Initial profile={profile} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-sm">
          {profile?.name ?? "Tu cuenta"}
        </span>
        <span className="block truncate text-faint text-xs">
          {profile?.email ?? "Ver y editar"}
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-faint" />
    </Link>
  );
}

/** Signing out stays one click from anywhere, not a stop on the account screen. */
function SignOutButton() {
  const { logout } = useAuth();

  return (
    <button
      type="button"
      onClick={logout}
      title="Cerrar sesión"
      className="press grid size-11 shrink-0 place-items-center rounded-xl text-faint hover:bg-surface-raised hover:text-text"
    >
      <LogOut className="size-4" />
      <span className="sr-only">Cerrar sesión</span>
    </button>
  );
}

/** The account's own mark, until it has a picture: the first letter of its name. */
function Initial({ profile }: { profile: Profile | undefined }) {
  const source = profile ? profile.name?.trim() || profile.email : "·";

  return (
    <span
      aria-hidden
      className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent/15 font-semibold text-accent text-sm ring-1 ring-accent/25"
    >
      {source.slice(0, 1).toUpperCase()}
    </span>
  );
}

function Bar() {
  const more = useOpenHere();
  const cell = barCell(useAddress());

  return (
    <>
      <nav
        aria-label="Secciones"
        className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-[1fr_1fr_4rem_1fr_1fr] border-line border-t bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        {/* The rail's mark in the shape the bar has room for: a pill behind the
            icon. The span is one cell wide, so moving by its own width is
            moving by cells, plus the gap «+» sits in. */}
        <span
          aria-hidden
          data-nav-mark
          data-on={cell !== -1}
          style={
            {
              "--cell": Math.max(cell, 0),
              "--gap": cell >= 2 ? "4rem" : "0rem",
            } as CSSProperties
          }
          className="nav-mark pointer-events-none absolute top-1.5 left-0 grid w-[calc((100%-4rem)/4)] translate-x-[calc(var(--cell)*100%+var(--gap))] place-items-center"
        >
          <span
            className={cn(MARK, "h-7 w-12 rounded-lg bg-gradient-to-b to-violet/12")}
          />
        </span>

        {BAR.slice(0, 2).map((item, index) => (
          <BarItem key={item.label} item={item} active={index === cell} />
        ))}

        {/* The action the design anchors the bar on. */}
        <div className="relative">
          <Link
            to="/transacciones/nueva"
            className="press -translate-x-1/2 -top-5 absolute left-1/2 grid size-14 place-items-center rounded-full border-4 border-ink bg-accent-solid text-accent-ink"
          >
            <Plus className="size-6" />
            <span className="sr-only">Registrar un movimiento</span>
          </Link>
        </div>

        {BAR.slice(2).map((item, index) => (
          <BarItem key={item.label} item={item} active={index + 2 === cell} />
        ))}
        <MoreButton open={more.open} active={cell === BAR_SIZE} onOpen={more.show} />
      </nav>

      <MoreSheet open={more.open} onClose={more.close} onNavigate={more.leave} />
    </>
  );
}

/**
 * The one shape every bar entry takes, link or button.
 *
 * The label steps down below 380px, and again below 360px, because that is
 * where "Transacciones" stops fitting in its cell — measured, not guessed.
 */
const BAR_ITEM =
  "press relative flex min-w-0 flex-col items-center gap-1.5 pt-2.5 pb-2 text-[0.5625rem] min-[360px]:text-[0.625rem] min-[380px]:text-[0.6875rem]";

const BAR_ON = "font-medium text-accent";
const BAR_OFF = "text-muted";

function BarItem({ item, active }: { item: Destination; active: boolean }) {
  const { label, icon: Icon, to } = item;

  return (
    <Link
      to={to}
      activeOptions={{ exact: to === "/" }}
      className={cn(BAR_ITEM, active ? BAR_ON : BAR_OFF)}
    >
      <Icon className="size-5 shrink-0" />
      <span className="max-w-full truncate">{label}</span>
    </Link>
  );
}

/**
 * The way into everything the bar cannot fit.
 *
 * It carries the unfinished-setup dot on behalf of the entry inside it: the
 * mark exists so nobody loses the thread of connecting their bank, and a mark
 * hidden behind a sheet marks nothing.
 */
function MoreButton({
  open,
  active,
  onOpen,
}: {
  open: boolean;
  active: boolean;
  onOpen: () => void;
}) {
  const connecting = useConnecting();
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-expanded={open}
      aria-haspopup="dialog"
      // Lit on behalf of whatever is behind it, or somebody on Reportes is
      // told they are nowhere. Not `"page"`: that is one tap further in.
      aria-current={active ? "true" : undefined}
      className={cn(BAR_ITEM, active ? BAR_ON : BAR_OFF)}
    >
      <Menu className="size-5 shrink-0" />
      <span className="max-w-full truncate">Más</span>
      {connecting ? <Dot className="top-1.5 right-1/2 -mr-4" /> : null}
    </button>
  );
}

/**
 * Everything the rail shows and the bar has no room for: the rest of the
 * destinations, who is signed in, their settings, and the way out.
 *
 * A sheet rather than a second row of icons — a row that grows with each
 * release is how a phone ends up with eight five-pixel labels — and it closes
 * on going anywhere, because a menu that stays open over the screen it just
 * opened reads as the app having frozen.
 */
function MoreSheet({
  open,
  onClose,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  onNavigate: () => void;
}) {
  const { data: profile } = useQuery(profileQuery);
  const { logout } = useAuth();
  const address = useAddress();
  const row = railRow(address, useConnecting() !== null);
  const entry = (active: boolean) =>
    cn(
      ROW,
      "min-h-12 hover:bg-surface-raised",
      active ? cn(ROW_ON, "bg-surface-raised") : ROW_OFF,
    );

  return (
    <Sheet open={open} onClose={onClose} title="Más secciones">
      <div className="-mx-3 flex flex-col gap-1">
        <Link
          to="/perfil"
          onClick={onNavigate}
          className="press press-wide flex min-h-14 min-w-0 items-center gap-3 rounded-xl px-3 text-left hover:bg-surface-raised"
        >
          <Initial profile={profile} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium text-sm">
              {profile?.name ?? "Tu cuenta"}
            </span>
            <span className="block truncate text-faint text-xs">
              {profile?.email ?? "Ver y editar"}
            </span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-faint" />
        </Link>
        <Link
          to="/configuracion"
          onClick={onNavigate}
          className={entry(address === "/configuracion")}
        >
          <SlidersHorizontal className="size-4 shrink-0" />
          Configuración
        </Link>

        <span aria-hidden className="my-1 h-px bg-line" />

        {OVERFLOW.map(({ label, icon: Icon, to }, index) => (
          <Link
            key={label}
            to={to}
            onClick={onNavigate}
            className={entry(index + BAR_SIZE === row)}
          >
            <Icon className="size-4 shrink-0" />
            {label}
          </Link>
        ))}
        <ConnectLink
          active={row === DESTINATIONS.length}
          className={entry(row === DESTINATIONS.length)}
          onNavigate={onNavigate}
        />

        <span aria-hidden className="my-1 h-px bg-line" />

        <button
          type="button"
          onClick={logout}
          className={cn(entry(false), "text-left")}
        >
          <LogOut className="size-4 shrink-0" />
          Cerrar sesión
        </button>
      </div>
    </Sheet>
  );
}
