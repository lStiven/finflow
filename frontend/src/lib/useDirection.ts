import { useState } from "react";

/** Which side something ordered came in from; nothing for the first one. */
export function useDirection(at: string | number): "" | "forward" | "back" {
  const [state, setState] = useState<{
    at: string | number;
    from: "" | "forward" | "back";
  }>({ at, from: "" });

  if (state.at === at) return state.from;
  const from = at > state.at ? "forward" : "back";
  setState({ at, from });

  return from;
}
