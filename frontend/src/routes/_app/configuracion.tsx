import { createFileRoute } from "@tanstack/react-router";
import { alertChannelsQuery } from "@/api/queries";
import { PageHeader } from "@/components/PageHeader";
import { AlertsCard } from "@/settings/AlertsCard";
import { DeleteAccountCard } from "@/settings/DeleteAccountCard";

export const Route = createFileRoute("/_app/configuracion")({
  // Waited on, or somebody already connected would be offered to connect for
  // an instant. It never rejects: the card says it if it fails.
  loader: ({ context }) => context.queryClient.prefetchQuery(alertChannelsQuery),
  component: SettingsScreen,
});

/**
 * How the app talks to you, and leaving it. Who you are is Perfil; where data
 * enters, Conectar.
 */
function SettingsScreen() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <PageHeader title="Configuración" lead="Cómo te habla Finflow." />
      <AlertsCard />
      <DeleteAccountCard />
    </div>
  );
}
