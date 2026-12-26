import { CloudOff, RotateCw } from "lucide-react";
import { Component, type ReactNode, useState } from "react";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/cn";
import type { Shown } from "@/lib/shown";

/**
 * One piece of a screen that loads, refreshes and fails without the others.
 *
 * Its skeleton has the shape of what is coming. While the next answer is on
 * its way the last one stays, at full strength, with a light passing over it.
 * And whatever goes wrong inside, a failed read or a mistake of ours, is said
 * here, with the way to try again.
 */
export function Block<T>({
  shown,
  what,
  skeleton,
  className,
  bare = false,
  children,
}: {
  shown: Shown<T>;
  /** «tus categorías»: completes «Cargando…» and «No pude traer…». */
  what: string;
  skeleton: ReactNode;
  className?: string;
  /** Inside a card already: the skeleton and the failure bring none. */
  bare?: boolean;
  children: (value: T) => ReactNode;
}) {
  const { state, value, retry } = shown;
  const [waited, setWaited] = useState(false);
  if (state === "waiting" && !waited) setWaited(true);
  const frame = (content: ReactNode) =>
    bare ? (
      content
    ) : (
      <Card lift={false} className="h-full">
        {content}
      </Card>
    );

  return (
    <div
      aria-busy={state === "waiting" || state === "refreshing"}
      className={cn("relative min-w-0", className)}
    >
      <Guard what={what} frame={frame} onRetry={retry}>
        {value !== null ? (
          <div className={cn("h-full", waited && "reveal")}>
            <Draw value={value} draw={children} />
          </div>
        ) : state === "failed" ? (
          frame(<Failed what={what} onRetry={retry} />)
        ) : (
          frame(
            <>
              <div aria-hidden>{skeleton}</div>
              <span role="status" className="sr-only">
                Cargando {what}
              </span>
            </>,
          )
        )}
      </Guard>
      {state === "refreshing" ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-card"
        >
          <span className="glint absolute inset-0" />
        </span>
      ) : null}
    </div>
  );
}

/** What a block says instead of its content when it could not have it. */
export function Failed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="swap-in flex h-full min-h-40 flex-col items-center justify-center text-center"
    >
      <span className="grid size-12 place-items-center rounded-full bg-surface-raised text-violet">
        <CloudOff className="size-5" aria-hidden />
      </span>
      <p className="mt-3 text-sm">No pude traer {what}</p>
      <p className="text-faint text-xs">Lo demás de la pantalla sigue al día.</p>
      <button
        type="button"
        onClick={onRetry}
        className="press inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-cyan text-sm hover:underline"
      >
        <RotateCw className="size-3.5" aria-hidden />
        Intentar de nuevo
      </button>
    </div>
  );
}

/** Apart, so a mistake while drawing happens inside the guard and not around it. */
function Draw<T>({ value, draw }: { value: T; draw: (value: T) => ReactNode }) {
  return draw(value);
}

type GuardProps = {
  what: string;
  frame: (content: ReactNode) => ReactNode;
  onRetry: () => void;
  children: ReactNode;
};

/** Only a class can catch what a child throws while drawing. */
class Guard extends Component<GuardProps, { broken: boolean }> {
  override state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  /** Another answer is another chance: what broke may have been the last one. */
  override componentDidUpdate(before: GuardProps) {
    if (this.state.broken && before.children !== this.props.children) {
      this.setState({ broken: false });
    }
  }

  override render() {
    if (!this.state.broken) return this.props.children;
    return this.props.frame(
      <Failed
        what={this.props.what}
        onRetry={() => {
          this.props.onRetry();
          this.setState({ broken: false });
        }}
      />,
    );
  }
}
