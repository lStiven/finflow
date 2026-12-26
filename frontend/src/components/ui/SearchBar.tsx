import { Search } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";

export function SearchBar({
  label,
  placeholder,
  value,
  onSubmit,
  className,
}: {
  label: string;
  placeholder: string;
  value: string;
  onSubmit: (value: string | undefined) => void;
  className?: string;
}) {
  // Local until submitted: filtering on every keystroke would fire a request
  // per letter against an endpoint that reads a whole partition.
  const [draft, setDraft] = useState(value);
  // «Limpiar» and the back button change the filter from outside, and the box
  // follows. Without being remade, which would drop the focus of whoever typed.
  const [was, setWas] = useState(value);
  if (was !== value) {
    setWas(value);
    setDraft(value);
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(draft.trim() || undefined);
      }}
      className={cn("relative", className)}
    >
      <Search
        className="-translate-y-1/2 pointer-events-none absolute top-1/2 left-4 size-4 text-faint"
        aria-hidden
      />
      <input
        type="search"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className="h-11 w-full rounded-xl border border-line bg-surface pr-4 pl-11 text-base text-text placeholder:text-faint focus:border-accent focus:outline-none"
      />
    </form>
  );
}
