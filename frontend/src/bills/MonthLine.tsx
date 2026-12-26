import { ChevronDown } from "lucide-react";
import { useId } from "react";
import type { Bill, BillOccurrence } from "@/api/queries";
import { ChargeRow } from "@/bills/ChargeRow";
import { doneLabel, keyOf, tallyDone, upcomingLabel } from "@/bills/month";
import { useBillNames } from "@/bills/useBillNames";
import { Card } from "@/components/ui/Card";
import { Collapse } from "@/components/ui/Collapse";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";

/**
 * The month as a line of days.
 *
 * What is answered is folded above what is not, so opening the screen shows
 * what is left. The line runs through both: paying a charge sends its row up
 * into the answered part and the line behind it turns green, which is the one
 * thing on this screen meant to be remembered.
 */
export function MonthLine({
  title,
  upcoming,
  done,
  bills,
  today,
  showDone,
  instant,
  onToggleDone,
  fresh,
  arrived,
  onAct,
}: {
  title: string;
  upcoming: readonly BillOccurrence[];
  done: readonly BillOccurrence[];
  bills: readonly Bill[];
  today: string;
  showDone: boolean;
  /** The group was opened by a charge landing in it, not by a press. */
  instant: boolean;
  onToggleDone: () => void;
  fresh: string | null;
  arrived: ReadonlySet<string>;
  onAct: (key: string) => void;
}) {
  const id = useId();
  const names = useBillNames();
  const byId = new Map(bills.map((bill) => [bill.id, bill]));
  const tally = tallyDone(done);

  const rows = (list: readonly BillOccurrence[], joined: boolean, ends: boolean) =>
    list.map((occurrence, index) => {
      const key = keyOf(occurrence);

      return (
        <ChargeRow
          key={key}
          occurrence={occurrence}
          bill={byId.get(occurrence.bill_id)}
          names={names}
          today={today}
          showDay={list[index - 1]?.due_on !== occurrence.due_on}
          first={index === 0 && !joined}
          last={index === list.length - 1 && ends}
          fresh={fresh === key}
          arrived={arrived.has(key)}
          onAct={onAct}
        />
      );
    });

  return (
    <Card
      role="region"
      lift={false}
      aria-labelledby={`${id}-title`}
      className="flex flex-col px-4 py-4 sm:px-6 sm:py-5"
    >
      <div data-flip="line-head">
        <h2 id={`${id}-title`} className="font-semibold text-base">
          {title}
        </h2>
        {upcoming.length > 0 ? (
          <p className="mt-0.5 text-muted text-sm leading-relaxed">
            {upcomingLabel(upcoming, bills)}
          </p>
        ) : null}
      </div>

      {done.length > 0 ? (
        <>
          <button
            type="button"
            data-flip="line-fold"
            onClick={onToggleDone}
            aria-expanded={showDone}
            aria-controls={`${id}-done`}
            className="press press-wide mt-2 flex min-h-11 w-full items-center justify-between gap-3 rounded-lg text-left text-muted text-sm hover:text-text"
          >
            <span className="tabular-nums">{doneLabel(tally, formatMoney)}</span>
            <ChevronDown
              aria-hidden
              className={cn("chevron-turn size-4 shrink-0", showDone && "rotate-180")}
            />
          </button>
          <Collapse id={`${id}-done`} open={showDone} instant={instant}>
            <ul aria-label="Ya respondidas">
              {rows(done, false, upcoming.length === 0)}
            </ul>
          </Collapse>
        </>
      ) : null}

      {upcoming.length > 0 ? (
        <ul aria-label="Pendientes" className={cn(done.length === 0 && "mt-2")}>
          {rows(upcoming, showDone && done.length > 0, true)}
        </ul>
      ) : null}
    </Card>
  );
}
