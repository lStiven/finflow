import { type ReactNode, useEffect, useRef } from "react";
import { SuccessMark } from "@/components/ui/SuccessMark";

/** It worked, and what comes next. The form it answers is gone, so the focus comes here. */
export function AccessDone({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className="step-in-forward flex flex-col gap-4">
      <SuccessMark className="self-start" />
      <h1
        ref={heading}
        tabIndex={-1}
        className="font-semibold text-2xl tracking-tight focus:outline-none"
      >
        {title}
      </h1>
      {children}
    </div>
  );
}
