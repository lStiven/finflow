import { useState } from "react";
import { flushSync } from "react-dom";
import { useAddress } from "@/navigation/useAddress";

/**
 * Something the frame opens over the screen, and closes when the address
 * changes under it: the frame outlives the screens, so nothing else would — the
 * phone's Back would move the page behind an open sheet.
 */
export function useOpenHere() {
  const address = useAddress();
  const [openAt, setOpenAt] = useState<string | null>(null);
  if (openAt !== null && openAt !== address) setOpenAt(null);

  return {
    open: openAt === address,
    show: () => setOpenAt(address),
    close: () => setOpenAt(null),
    /**
     * For a link inside it. Closed before the router reads where the page was:
     * a sheet holds the page still, and held still it says it is at the top.
     */
    leave: () => flushSync(() => setOpenAt(null)),
  };
}
