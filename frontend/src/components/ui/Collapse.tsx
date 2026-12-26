import { type ReactNode, useState } from "react";
import { useReducedMotion } from "@/lib/useReducedMotion";

/**
 * Something that opens in place, and closes back into it.
 *
 * What is inside exists only while it is open or on its way shut, so a closed
 * panel costs nothing and holds nothing a keyboard can land on. Reversing half
 * way carries on from the height it had reached: it is one CSS transition.
 *
 * `instant` is for a panel opened by something arriving in it. The arrival is
 * the movement worth seeing, and a box unfolding around it would hide it.
 *
 * It takes no padding of its own: a closed panel would still be that tall.
 */
export function Collapse({
  open,
  instant = false,
  id,
  children,
}: {
  open: boolean;
  instant?: boolean;
  id?: string;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const [was, setWas] = useState(open);
  const [phase, setPhase] = useState<"rest" | "moving">("rest");

  if (was !== open) {
    setWas(open);
    // Nothing travels in either case, so no transition will end either.
    setPhase(instant || reduced ? "rest" : "moving");
  }

  return (
    <div
      id={id}
      className="collapse-panel"
      data-open={open}
      data-instant={instant}
      data-rest={open && phase === "rest"}
      inert={!open}
      onTransitionEnd={(event) => {
        // A panel inside this one ends its own transitions, and they bubble.
        if (event.target !== event.currentTarget) return;
        setPhase("rest");
      }}
    >
      <div>{open || phase === "moving" ? children : null}</div>
    </div>
  );
}
