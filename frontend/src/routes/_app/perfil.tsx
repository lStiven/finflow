import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronRight, LogOut, Mail } from "lucide-react";
import { alertChannelsQuery, profileQuery } from "@/api/queries";
import { useAuth } from "@/auth/AuthContext";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/Button";
import { NameCard } from "@/profile/NameCard";
import { PasswordCard } from "@/profile/PasswordCard";
import { TelegramCard } from "@/profile/TelegramCard";

export const Route = createFileRoute("/_app/perfil")({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(profileQuery),
      // Waited on, or somebody already connected would be offered to connect
      // for an instant. It never rejects: the card says it if it fails.
      context.queryClient.prefetchQuery(alertChannelsQuery),
    ]),
  component: ProfileScreen,
});

function ProfileScreen() {
  const { data: profile } = useSuspenseQuery(profileQuery);
  const { logout } = useAuth();

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <PageHeader
        title="Tu cuenta"
        lead="Cómo te llamamos, a qué Telegram te escribimos y con qué contraseña entras."
      />

      <NameCard profile={profile} />
      <TelegramCard />
      <PasswordCard />

      {/*
       * The address itself lives on one screen only, so there is never a
       * second copy to disagree with it — but this is where people come
       * looking for it, so the way there is one tap.
       */}
      <Link
        to="/conectar"
        className="press press-wide flex min-h-14 items-center gap-3 rounded-card border border-line bg-surface px-5 py-3.5 hover:bg-surface-raised"
      >
        <Mail className="size-4 shrink-0 text-faint" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-sm">Tu dirección de reenvío</span>
          <span className="mt-0.5 block text-faint text-xs">
            Verla, copiarla y revisar tus bancos
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden />
      </Link>

      <Button variant="ghost" className="self-start" onClick={logout}>
        <LogOut className="size-4" aria-hidden />
        Cerrar sesión
      </Button>
    </div>
  );
}
