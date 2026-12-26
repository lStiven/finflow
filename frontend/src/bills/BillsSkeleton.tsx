import { cn } from "@/lib/cn";

function Bone({ className }: { className: string }) {
  return <div className={cn("shimmer rounded-lg bg-surface-raised", className)} />;
}

/** The figure, its bar and its line, at their own heights. */
export function SummarySkeleton() {
  return (
    <div aria-hidden>
      <Bone className="h-5 w-28" />
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <Bone className="mt-1 h-11 w-60" />
        <Bone className="h-5 w-52" />
      </div>
      <Bone className="mt-4 h-2 w-full rounded-full" />
    </div>
  );
}

/** The month's line: a heading, the folded group, and some days. */
export function MonthSkeleton() {
  return (
    <div>
      <div aria-hidden className="fade-in flex flex-col">
        <Bone className="h-6 w-44" />
        <Bone className="mt-1 h-5 w-64" />
        <Bone className="mt-4 h-6 w-56" />
        <div className="mt-3 flex flex-col">
          {["w-32", "w-40", "w-28", "w-36", "w-32"].map((width, index) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: five fixed placeholders
              key={index}
              className="grid h-15 grid-cols-[2.5rem_2.75rem_minmax(0,1fr)] items-center"
            >
              <Bone className="h-8 w-6" />
              <Bone className="mx-auto size-6 rounded-full" />
              <div className="flex items-center justify-between gap-3 pl-1.5">
                <Bone className={cn("h-5", width)} />
                <Bone className="h-5 w-20" />
              </div>
            </div>
          ))}
        </div>
      </div>
      <span role="status" className="sr-only">
        Cargando tus facturas
      </span>
    </div>
  );
}

/** «Mis facturas»: a heading and its rows. */
export function ListSkeleton() {
  return (
    <div>
      <div aria-hidden className="fade-in flex flex-col">
        <Bone className="h-6 w-28" />
        {["w-32", "w-40", "w-28", "w-36", "w-32", "w-40"].map((width, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: six fixed placeholders
          <div key={index} className="flex h-17 items-center gap-3">
            <Bone className="size-10 rounded-xl" />
            <Bone className={cn("h-5", width)} />
            <Bone className="ml-auto h-5 w-20" />
          </div>
        ))}
      </div>
      <span role="status" className="sr-only">
        Cargando tus facturas
      </span>
    </div>
  );
}
