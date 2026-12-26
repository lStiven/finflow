import { useEffect, useRef, useState } from "react";
import type { Bill } from "@/api/queries";
import { BillRow } from "@/bills/BillRow";
import { splitBills } from "@/bills/month";
import { Suggestions } from "@/bills/Suggestions";
import { useBillNames } from "@/bills/useBillNames";
import { Card } from "@/components/ui/Card";
import { useFlip } from "@/lib/useFlip";

const SLIDE = { duration: 360, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" };

/** Everything declared, whatever month it is: the place to change a bill. */
export function BillList({
  bills,
  today,
  onEdit,
}: {
  bills: readonly Bill[];
  today: string;
  onEdit: (bill: Bill) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const names = useBillNames();
  const { active, paused } = splitBills(bills);
  const [known, setKnown] = useState(() => new Set(bills.map((bill) => bill.id)));
  const [arrived, setArrived] = useState<ReadonlySet<string>>(new Set());
  const [follow, setFollow] = useState<{ billId: string | null } | null>(null);

  if (bills.length !== known.size || bills.some((bill) => !known.has(bill.id))) {
    setArrived(
      new Set(bills.filter((bill) => !known.has(bill.id)).map((bill) => bill.id)),
    );
    setKnown(new Set(bills.map((bill) => bill.id)));
  }

  useFlip(list, bills.map((bill) => `${bill.id}${bill.status}`).join("|"), SLIDE);

  // The row that was pressed is gone from where it was; the focus goes with it,
  // or to the head of the list when there is no row left to go to.
  useEffect(() => {
    if (!follow) return;
    const at = document.activeElement;
    if (at !== null && at !== document.body) return;
    const target = follow.billId
      ? `[data-flip="${CSS.escape(follow.billId)}"] [data-focus]`
      : "h2";
    list.current?.querySelector<HTMLElement>(target)?.focus({ preventScroll: true });
  }, [follow]);

  const rows = (group: readonly Bill[]) => (
    <ul>
      {group.map((bill) => (
        <BillRow
          key={bill.id}
          bill={bill}
          names={names}
          today={today}
          arrived={arrived.has(bill.id)}
          onEdit={onEdit}
          onMoved={(billId) => setFollow({ billId })}
          onGone={() => setFollow({ billId: null })}
        />
      ))}
    </ul>
  );

  return (
    <div ref={list} className="flex flex-col gap-4 sm:gap-5">
      {active.length > 0 ? (
        <Card lift={false} className="px-4 py-3 sm:px-6 sm:py-4">
          <Heading count={active.length}>Activas</Heading>
          {rows(active)}
        </Card>
      ) : null}
      {paused.length > 0 ? (
        <Card lift={false} className="px-4 py-3 sm:px-6 sm:py-4">
          <Heading count={paused.length}>En pausa</Heading>
          {rows(paused)}
        </Card>
      ) : null}
      <Suggestions today={today} />
    </div>
  );
}

function Heading({ children, count }: { children: string; count: number }) {
  return (
    <h2
      tabIndex={-1}
      data-flip={children}
      className="flex items-center gap-2 pb-1 font-semibold text-base focus:outline-none"
    >
      {children}
      <span className="rounded-full bg-surface-raised px-2 py-0.5 font-normal text-faint text-xs tabular-nums">
        {count}
      </span>
    </h2>
  );
}
