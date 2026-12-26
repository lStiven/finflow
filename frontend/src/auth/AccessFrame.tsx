import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { NeonBackdrop } from "@/components/NeonBackdrop";

/** The card the two password-recovery screens are drawn on. */
export function AccessFrame({
  back = true,
  children,
}: {
  /** The way back to signing in, unless the card already ends with it. */
  back?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <NeonBackdrop />
      <main className="relative mx-auto flex min-h-dvh w-full max-w-md items-center px-5 py-12">
        <section className="w-full">
          <div className="surface surface-static glow-accent overflow-x-clip rounded-card border border-line bg-surface/80 p-6 backdrop-blur-xl sm:p-8">
            {children}
          </div>
          {back ? (
            <p className="mt-2 text-center text-text/85 text-xs">
              <Link
                to="/login"
                className="press inline-flex min-h-11 items-center px-3 underline-offset-4 hover:text-text hover:underline"
              >
                Volver a entrar
              </Link>
            </p>
          ) : null}
        </section>
      </main>
    </>
  );
}
