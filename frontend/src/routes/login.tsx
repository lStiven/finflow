import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { AccessForm } from "@/auth/AccessForm";
import { AccessPanel, AccessSteps } from "@/auth/AccessPitch";
import type { AccessMode } from "@/auth/access";
import { BetaMark } from "@/components/BetaMark";
import { NeonBackdrop } from "@/components/NeonBackdrop";

export const Route = createFileRoute("/login")({
  beforeLoad: ({ context }) => {
    if (context.session) throw redirect({ to: "/" });
  },
  component: LoginScreen,
});

function LoginScreen() {
  const [mode, setMode] = useState<AccessMode>("login");

  return (
    <>
      <NeonBackdrop />

      {/*
       * `items-start`, not `items-center`: registering asks for one field
       * more than signing in, and a card centred in the viewport grows half
       * of that upwards — the top edge slides out from under the cursor on
       * the very control that was just clicked.
       *
       * The offset scales with the viewport so the anchoring does not read as
       * glued to the top on a tall monitor, and stays a thumb's width down on
       * a phone.
       */}
      <main className="relative mx-auto grid min-h-dvh w-full max-w-6xl items-start gap-12 px-5 py-[clamp(2.5rem,9vh,7rem)] lg:grid-cols-[1.05fr_minmax(24rem,26rem)] lg:gap-16 lg:px-10">
        <AccessPanel mode={mode} />

        <section className="w-full min-w-0">
          <div className="surface surface-static rise glow-accent overflow-x-clip rounded-card border border-line bg-surface/80 p-6 backdrop-blur-xl sm:p-8">
            <AccessForm mode={mode} onMode={setMode} />
          </div>

          <p className="mt-5 text-center text-text/80 text-xs">
            Al continuar aceptas que Finflow lea los correos que le reenvíes, y solo
            esos.
          </p>

          <AccessSteps mode={mode} />
        </section>
      </main>

      <BetaMark className="fixed right-5 bottom-4 z-10 sm:right-7 sm:bottom-5" />
    </>
  );
}
