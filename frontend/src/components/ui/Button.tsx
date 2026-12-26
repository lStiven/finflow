import { Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { cn } from "@/lib/cn";

type Variant = "primary" | "ghost" | "quiet";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  full?: boolean;
  ref?: Ref<HTMLButtonElement>;
  /**
   * What it says while its work is under way. It keeps the focus and stops
   * answering, where `disabled` would drop somebody on a keyboard out to the
   * top of the page.
   */
  busy?: ReactNode | false;
};

const variants = {
  primary:
    "bg-accent-solid text-accent-ink hover:brightness-108 active:brightness-95 font-semibold",
  ghost:
    "border border-line bg-surface text-text hover:bg-surface-raised active:bg-surface",
  quiet: "text-muted hover:text-text",
} as const;

/**
 * The button's look, for the few things that must look like one and are not
 * one — a link that leaves the app, which has to stay an `<a>` to be opened
 * in a new tab or copied.
 */
export function buttonClass(variant: Variant = "primary", full = false): string {
  return cn(
    "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3",
    "press text-sm",
    "disabled:cursor-not-allowed disabled:opacity-45",
    variants[variant],
    full && "w-full",
  );
}

export function Button({
  variant = "primary",
  full = false,
  busy = false,
  className,
  disabled,
  onClick,
  children,
  ...rest
}: Props) {
  const working = busy !== false;

  return (
    <button
      type="button"
      disabled={disabled}
      aria-disabled={working || undefined}
      onClick={working ? undefined : onClick}
      className={cn(
        buttonClass(variant, full),
        working && "cursor-progress opacity-80",
        className,
      )}
      {...rest}
    >
      {working ? (
        <span className="swap-in inline-flex items-center gap-2">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          {busy}
        </span>
      ) : (
        children
      )}
    </button>
  );
}
